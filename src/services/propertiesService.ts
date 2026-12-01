import { supabase, isSupabaseConfigured } from '../supabase'
import type { Owner, PropertyDetails, PropertyContact, PropertyTenant, Tenant, Contract, UtilityAssignment } from '../types/database.types'

export interface PropertyDraft {
  id?: string
  name: string
  address: string
  city: string
  owner_rent: number
  notes: string
  owner: Pick<Owner, 'id' | 'name' | 'phone' | 'email' | 'notes'>
  contacts: Omit<PropertyContact, 'id' | 'property_id' | 'created_at'>[]
  tenantRelations: (Omit<PropertyTenant, 'id' | 'property_id' | 'tenant_id' | 'created_at'> & { tenant: Pick<Tenant, 'id' | 'name' | 'phone' | 'email' | 'notes'> })[]
  landlordContract: Pick<Contract, 'id' | 'contract_start' | 'contract_end' | 'file_path' | 'notes'> | null
  tenantContracts: (Pick<Contract, 'id' | 'property_tenant_id' | 'contract_start' | 'contract_end' | 'file_path' | 'notes'>)[]
  utilities: Omit<UtilityAssignment, 'id' | 'property_id' | 'created_at'>[]
}

export async function listOwners() {
  if (!isSupabaseConfigured || !supabase) return []
  const { data, error } = await supabase.from('owners').select('*').order('name')
  if (error) throw error
  return data as Owner[]
}

export async function listTenants() {
  if (!isSupabaseConfigured || !supabase) return []
  const { data, error } = await supabase.from('tenants').select('*').order('name')
  if (error) throw error
  return data as Tenant[]
}

export async function listProperties(): Promise<PropertyDetails[]> {
  if (!isSupabaseConfigured || !supabase) return []
  const { data, error } = await supabase
    .from('properties')
    .select('*, owner:owners(*), contacts:property_contacts(*), tenants:property_tenants(*, tenant:tenants(*)), contracts(*), utilities:utility_assignments(*)')
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data ?? []) as unknown as PropertyDetails[]
}

export async function uploadContract(file: File, kind: 'landlord' | 'tenant') {
  if (!isSupabaseConfigured || !supabase) throw new Error('Supabase אינו מוגדר')
  const safeName = file.name.replace(/[^a-zA-Z0-9.-]/g, '-')
  const path = `${kind}/${Date.now()}-${safeName}`
  const { error } = await supabase.storage.from('contracts').upload(path, file, { upsert: true, contentType: 'application/pdf' })
  if (error) throw error
  return supabase.storage.from('contracts').getPublicUrl(path).data.publicUrl
}

async function ensureOwner(owner: PropertyDraft['owner']) {
  if (!supabase) throw new Error('Supabase אינו מוגדר')
  if (owner.id) {
    const { error } = await supabase.from('owners').update({ name: owner.name, phone: owner.phone, email: owner.email, notes: owner.notes }).eq('id', owner.id)
    if (error) throw error
    return owner.id
  }
  const { data, error } = await supabase.from('owners').insert({ name: owner.name, phone: owner.phone, email: owner.email, notes: owner.notes }).select('id').single()
  if (error) throw error
  return data.id
}

async function ensureTenant(tenant: PropertyDraft['tenantRelations'][number]['tenant']) {
  if (!supabase) throw new Error('Supabase אינו מוגדר')
  if (tenant.id) {
    const { error } = await supabase.from('tenants').update({ name: tenant.name, phone: tenant.phone, email: tenant.email, notes: tenant.notes }).eq('id', tenant.id)
    if (error) throw error
    return tenant.id
  }
  const { data, error } = await supabase.from('tenants').insert({ name: tenant.name, phone: tenant.phone, email: tenant.email, notes: tenant.notes }).select('id').single()
  if (error) throw error
  return data.id
}

export async function saveProperty(draft: PropertyDraft) {
  if (!isSupabaseConfigured || !supabase) throw new Error('מצב דמו: חיבור ל-Supabase נדרש לשמירה מתמשכת')
  const ownerId = await ensureOwner(draft.owner)
  const propertyPayload = { owner_id: ownerId, name: draft.name, address: draft.address, city: draft.city || null, owner_rent: draft.owner_rent, notes: draft.notes || null }
  let propertyId = draft.id
  if (propertyId) {
    const { error } = await supabase.from('properties').update(propertyPayload).eq('id', propertyId)
    if (error) throw error
  } else {
    const { data, error } = await supabase.from('properties').insert(propertyPayload).select('id').single()
    if (error) throw error
    propertyId = data.id
  }

  await supabase.from('property_contacts').delete().eq('property_id', propertyId)
  if (draft.contacts.length) {
    const { error } = await supabase.from('property_contacts').insert(draft.contacts.map(contact => ({ ...contact, property_id: propertyId })))
    if (error) throw error
  }

  await supabase.from('property_tenants').delete().eq('property_id', propertyId)
  const relationIds: Record<string, string> = {}
  for (const relation of draft.tenantRelations) {
    const tenantId = await ensureTenant(relation.tenant)
    const { data, error } = await supabase.from('property_tenants').insert({
      property_id: propertyId, tenant_id: tenantId, employee_count: relation.employee_count,
      rent_per_employee: relation.rent_per_employee, start_date: relation.start_date,
      end_date: relation.end_date || null, notes: relation.notes,
    }).select('id').single()
    if (error) throw error
    relationIds[relation.tenant.id || relation.tenant.name] = data.id
  }

  await supabase.from('utility_assignments').delete().eq('property_id', propertyId)
  if (draft.utilities.length) {
    const { error } = await supabase.from('utility_assignments').insert(draft.utilities.map(utility => ({ ...utility, property_id: propertyId })))
    if (error) throw error
  }

  await supabase.from('contracts').delete().eq('property_id', propertyId)
  if (draft.landlordContract) {
    const { error } = await supabase.from('contracts').insert({
      property_id: propertyId, property_tenant_id: null, contract_type: 'landlord', file_path: draft.landlordContract.file_path,
      contract_start: draft.landlordContract.contract_start, contract_end: draft.landlordContract.contract_end || null,
      notes: draft.landlordContract.notes,
    })
    if (error) throw error
  }
  for (const contract of draft.tenantContracts) {
    const relationId = contract.property_tenant_id ? relationIds[contract.property_tenant_id] : undefined
    if (!relationId) continue
    const { error } = await supabase.from('contracts').insert({
      property_id: propertyId, property_tenant_id: relationId, contract_type: 'tenant', file_path: contract.file_path,
      contract_start: contract.contract_start, contract_end: contract.contract_end || null, notes: contract.notes,
    })
    if (error) throw error
  }
  return propertyId
}

export async function deleteProperty(propertyId: string) {
  if (!isSupabaseConfigured || !supabase) throw new Error('מצב דמו: חיבור ל-Supabase נדרש למחיקה')
  const { error } = await supabase.from('properties').delete().eq('id', propertyId)
  if (error) throw error
}
