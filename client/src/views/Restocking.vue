<template>
  <div class="restocking">
    <div class="page-header">
      <h2>Restocking Planner</h2>
      <p>Set your budget and review recommended items based on demand forecasts</p>
    </div>

    <div v-if="loading" class="loading">Loading...</div>
    <div v-else-if="error" class="error">{{ error }}</div>
    <div v-else>
      <!-- Budget Section -->
      <div class="card budget-card">
        <div class="card-header">
          <h3 class="card-title">Available Budget</h3>
          <span class="budget-display">${{ budget.toLocaleString() }}</span>
        </div>
        <div class="budget-controls">
          <span class="budget-label">$0</span>
          <input type="range" min="0" max="500000" step="1000" v-model.number="budget" class="budget-slider" />
          <span class="budget-label">$500,000</span>
        </div>
        <div class="budget-summary">
          <div class="summary-item">
            <span class="summary-label">Items to restock</span>
            <span class="summary-value">{{ recommendations.length }}</span>
          </div>
          <div class="summary-item">
            <span class="summary-label">Estimated cost</span>
            <span class="summary-value">${{ totalCost.toLocaleString() }}</span>
          </div>
          <div class="summary-item">
            <span class="summary-label">Budget remaining</span>
            <span class="summary-value" :class="{ 'remaining-positive': budget - totalCost >= 0 }">${{ (budget - totalCost).toLocaleString() }}</span>
          </div>
        </div>
      </div>

      <!-- Success state -->
      <div class="success-card" v-if="submitted">
        <div class="success-icon">&#10003;</div>
        <h3>Order Submitted Successfully</h3>
        <p>Your restocking order has been placed. Expected delivery in 7 days. View it in the <router-link to="/orders">Orders tab</router-link> under "Restocking Orders".</p>
        <button class="btn-secondary" @click="placeAnotherOrder">Plan Another Order</button>
      </div>

      <!-- Recommendations table -->
      <div class="card" v-else>
        <div class="card-header">
          <h3 class="card-title">Recommended Items ({{ recommendations.length }})</h3>
          <p class="card-subtitle">Sorted by highest demand gap — items that fit within your budget</p>
        </div>

        <div v-if="recommendations.length === 0" class="empty-state">
          No items fit within the current budget, or all items are adequately stocked.
        </div>

        <div v-else>
          <div class="table-container">
            <table class="restock-table">
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Item Name</th>
                  <th>Category</th>
                  <th>Current Stock</th>
                  <th>Forecasted Demand</th>
                  <th>Gap</th>
                  <th>Qty to Order</th>
                  <th>Unit Cost</th>
                  <th>Total Cost</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="item in recommendations" :key="item.sku">
                  <td><code class="sku">{{ item.sku }}</code></td>
                  <td><strong>{{ item.name }}</strong></td>
                  <td>{{ item.category }}</td>
                  <td>{{ item.current_stock }}</td>
                  <td>{{ item.forecasted_demand }}</td>
                  <td><span class="gap-badge">+{{ item.gap }}</span></td>
                  <td><strong>{{ item.quantity }}</strong></td>
                  <td>${{ item.unit_cost.toLocaleString() }}</td>
                  <td><strong>${{ item.total_cost.toLocaleString() }}</strong></td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="order-footer">
            <div class="order-total">
              Total: <strong>${{ totalCost.toLocaleString() }}</strong>
            </div>
            <button class="btn-primary" @click="placeOrder" :disabled="submitting || recommendations.length === 0">
              {{ submitting ? 'Placing Order...' : 'Place Order' }}
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import { ref, computed, onMounted } from 'vue'
import { api } from '../api'

export default {
  name: 'Restocking',
  setup() {
    const budget = ref(50000)
    const demandForecasts = ref([])
    const inventoryItems = ref([])
    const loading = ref(true)
    const submitting = ref(false)
    const submitted = ref(false)
    const error = ref(null)

    const recommendations = computed(() => {
      const candidates = []

      for (const forecast of demandForecasts.value) {
        const inventory = inventoryItems.value.find(inv => inv.sku === forecast.item_sku)
        const currentStock = inventory?.quantity_on_hand ?? 0
        const gap = forecast.forecasted_demand - currentStock

        if (gap <= 0) continue

        const unit_cost = inventory?.unit_cost ?? 100
        const restock_quantity = gap
        const item_total = restock_quantity * unit_cost
        const category = forecast.category || inventory?.category || ''

        candidates.push({
          sku: forecast.item_sku,
          name: forecast.item_name,
          category,
          quantity: restock_quantity,
          unit_cost,
          total_cost: item_total,
          gap,
          forecasted_demand: forecast.forecasted_demand,
          current_stock: currentStock
        })
      }

      // Sort by gap descending
      candidates.sort((a, b) => b.gap - a.gap)

      // Greedy selection within budget
      let totalSpent = 0
      const selected = []

      for (const item of candidates) {
        if (totalSpent + item.total_cost <= budget.value) {
          selected.push(item)
          totalSpent += item.total_cost
        }
      }

      return selected
    })

    const totalCost = computed(() => {
      return recommendations.value.reduce((sum, item) => sum + item.total_cost, 0)
    })

    const loadData = async () => {
      loading.value = true
      error.value = null
      try {
        const [forecasts, inventory] = await Promise.all([
          api.getDemandForecasts(),
          api.getInventory()
        ])
        demandForecasts.value = forecasts
        inventoryItems.value = inventory
      } catch (err) {
        error.value = 'Failed to load data: ' + err.message
        console.error(err)
      } finally {
        loading.value = false
      }
    }

    const placeOrder = async () => {
      submitting.value = true
      error.value = null
      try {
        await api.submitRestockingOrder(
          recommendations.value.map(item => ({
            sku: item.sku,
            name: item.name,
            category: item.category,
            quantity: item.quantity,
            unit_cost: item.unit_cost,
            total_cost: item.total_cost
          }))
        )
        submitted.value = true
      } catch (err) {
        error.value = 'Failed to place order: ' + err.message
        console.error(err)
      } finally {
        submitting.value = false
      }
    }

    const placeAnotherOrder = () => {
      submitted.value = false
      loadData()
    }

    onMounted(loadData)

    return {
      budget,
      demandForecasts,
      inventoryItems,
      loading,
      submitting,
      submitted,
      error,
      recommendations,
      totalCost,
      placeOrder,
      placeAnotherOrder
    }
  }
}
</script>

<style scoped>
.budget-card { margin-bottom: 1.5rem; }

.budget-display {
  font-size: 1.5rem;
  font-weight: 700;
  color: var(--accent-text);
}

.budget-controls {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: 1rem 0;
}

.budget-slider {
  flex: 1;
  height: 6px;
  accent-color: var(--accent);
  cursor: pointer;
}

.budget-label {
  font-size: 0.8rem;
  color: var(--text-secondary);
  min-width: 50px;
}

.budget-summary {
  display: flex;
  gap: 2rem;
  padding-top: 1rem;
  border-top: 1px solid var(--border-subtle);
}

.summary-label {
  display: block;
  font-size: 0.75rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--text-secondary);
  margin-bottom: 0.25rem;
}

.summary-value {
  font-size: 1.25rem;
  font-weight: 700;
  color: var(--text-primary);
}

.remaining-positive { color: #059669; }

.card-subtitle {
  font-size: 0.8rem;
  color: var(--text-secondary);
}

.restock-table {
  width: 100%;
  border-collapse: collapse;
}

.sku {
  font-family: monospace;
  font-size: 0.8rem;
  background: var(--bg-elevated);
  padding: 0.1rem 0.4rem;
  border-radius: 4px;
  color: var(--text-secondary);
}

.gap-badge {
  display: inline-block;
  background: var(--warning-bg);
  color: var(--warning-text);
  font-weight: 700;
  font-size: 0.8rem;
  padding: 0.15rem 0.5rem;
  border-radius: 6px;
}

.order-footer {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 1.5rem;
  padding-top: 1rem;
  border-top: 1px solid var(--border);
  margin-top: 1rem;
}

.order-total {
  font-size: 1rem;
  color: var(--text-primary);
}

.btn-primary {
  background: var(--accent);
  color: white;
  border: none;
  padding: 0.625rem 1.5rem;
  border-radius: 8px;
  font-weight: 600;
  font-size: 0.938rem;
  cursor: pointer;
  transition: background 0.2s;
}

.btn-primary:hover:not(:disabled) { background: #ea6c0a; }
.btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }

.btn-secondary {
  background: var(--bg-elevated);
  color: var(--text-primary);
  border: 1px solid var(--border);
  padding: 0.625rem 1.5rem;
  border-radius: 8px;
  font-weight: 600;
  font-size: 0.938rem;
  cursor: pointer;
  transition: background 0.2s;
  margin-top: 1rem;
}

.btn-secondary:hover { background: var(--bg-row-hover); }

.success-card {
  background: var(--success-bg);
  border: 1px solid #bbf7d0;
  border-radius: 10px;
  padding: 2.5rem;
  text-align: center;
}

.success-icon {
  width: 48px;
  height: 48px;
  background: #059669;
  color: white;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 1.5rem;
  font-weight: 700;
  margin: 0 auto 1rem;
}

.success-card h3 {
  font-size: 1.25rem;
  font-weight: 700;
  color: var(--success-text);
  margin-bottom: 0.5rem;
}

.success-card p {
  color: var(--success-text);
  font-size: 0.938rem;
}

.success-card a {
  color: var(--accent-text);
  font-weight: 600;
}

.empty-state {
  text-align: center;
  padding: 3rem;
  color: var(--text-secondary);
  font-size: 0.938rem;
}
</style>
