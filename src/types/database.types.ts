export type UtilityType = 'electricity' | 'water' | 'gas' | 'arnona'
export type PayerType = 'owner' | 'tenant' | 'company' | 'other'
export type ContractType = 'landlord' | 'tenant'
export type PaymentStatus = 'pending' | 'paid' | 'partial' | 'overdue' | 'cancelled'

export interface Owner { id: string; name: string; phone: string | null; email: string | null; notes: string | null; created_at: string }
export interface Property { id: string; owner_id: string; name: string; address: string; city: string | null; owner_rent: number; notes: string | null; created_at: string }
export interface PropertyContact { id: string; property_id: string; name: string; phone: string | null; role: string | null; notes: string | null; created_at: string }
export interface Tenant { id: string; name: string; phone: string | null; email: string | null; notes: string | null; created_at: string }
export interface PropertyTenant { id: string; property_id: string; tenant_id: string; employee_count: number; rent_per_employee: number; start_date: string; end_date: string | null; notes: string | null; created_at: string }
export interface Contract { id: string; property_id: string; property_tenant_id: string | null; contract_type: ContractType; file_path: string | null; contract_start: string; contract_end: string | null; notes: string | null; created_at: string }
export interface Payment { id: string; contract_id: string; amount: number; due_date: string; paid_at: string | null; status: PaymentStatus; description: string | null; notes: string | null; created_at: string }
export interface UtilityAssignment { id: string; property_id: string; utility_type: UtilityType; payer_type: PayerType; payer_name: string | null; notes: string | null; created_at: string }

export interface PropertyDetails extends Property {
  owner: Owner
  contacts: PropertyContact[]
  tenants: (PropertyTenant & { tenant: Tenant })[]
  contracts: Contract[]
  utilities: UtilityAssignment[]
}
