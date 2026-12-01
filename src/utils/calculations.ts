import type { PropertyDetails } from '../types/database.types'

export function isRelationActive(startDate: string, endDate: string | null, date = new Date()) {
  const start = new Date(`${startDate}T00:00:00`)
  const end = endDate ? new Date(`${endDate}T23:59:59`) : null
  return start <= date && (!end || date <= end)
}

export function monthlyTenantIncome(property: PropertyDetails, date = new Date()) {
  return property.tenants
    .filter(({ start_date, end_date }) => isRelationActive(start_date, end_date, date))
    .reduce((sum, relation) => sum + relation.employee_count * relation.rent_per_employee, 0)
}

export function monthlyGrossProfit(property: PropertyDetails, date = new Date()) {
  return monthlyTenantIncome(property, date) - Number(property.owner_rent)
}
