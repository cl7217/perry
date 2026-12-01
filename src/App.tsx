import { useEffect, useMemo, useState } from 'react'
import { Building2, CalendarDays, CircleDollarSign, Download, Filter, Pencil, Plus, Search, Trash2, Users, X, Phone } from 'lucide-react'
import { isSupabaseConfigured } from './supabase'
import type { Owner, Tenant, PropertyDetails } from './types/database.types'
import { deleteProperty, listOwners, listProperties, listTenants, saveProperty, uploadContract } from './services/propertiesService'
import type { PropertyDraft } from './services/propertiesService'
import { monthlyGrossProfit, monthlyTenantIncome } from './utils/calculations'

const CURRENCY = new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS', maximumFractionDigits: 0 })
const utilityLabels = { electricity: 'חשמל', water: 'מים', gas: 'גז', arnona: 'ארנונה' } as const
const utilityTypes = ['electricity', 'water', 'gas', 'arnona'] as const
const payerLabels = { owner: 'בעל הדירה', tenant: 'הלקוח', company: 'חברת PERRY', other: 'אחר' } as const

function defaultUtilities(propertyUtilities: PropertyDetails['utilities']) {
  return utilityTypes.map(utilityType => {
    const existing = propertyUtilities.find(item => item.utility_type === utilityType)
    return {
      utility_type: utilityType,
      payer_type: existing?.payer_type ?? ('owner' as const),
      payer_name: existing?.payer_name ?? null,
      notes: existing?.notes ?? null,
    }
  })
}

const demoProperty: PropertyDetails = {
  id: 'demo-1', owner_id: 'demo-owner', name: 'דירה ברחוב הגיבורים 3', address: 'רחוב הגיבורים 3', city: 'יקנעם עילית', owner_rent: 3000, notes: 'החוזה מתחדש באופן שנתי.', created_at: new Date().toISOString(),
  owner: { id: 'demo-owner', name: 'משה לוי', phone: '050-0000000', email: null, notes: null, created_at: new Date().toISOString() },
  contacts: [{ id: 'demo-contact', property_id: 'demo-1', name: 'דני כהן', phone: '052-0000000', role: 'איש קשר בנכס', notes: null, created_at: new Date().toISOString() }],
  tenants: [{ id: 'demo-relation', property_id: 'demo-1', tenant_id: 'demo-tenant', employee_count: 3, rent_per_employee: 1500, start_date: '2026-11-29', end_date: '2027-11-29', notes: null, created_at: new Date().toISOString(), tenant: { id: 'demo-tenant', name: 'חברת אלפא בע"מ', phone: null, email: null, notes: null, created_at: new Date().toISOString() } }],
  contracts: [],
  utilities: [
    { id: 'u1', property_id: 'demo-1', utility_type: 'electricity', payer_type: 'owner', payer_name: null, notes: null, created_at: new Date().toISOString() },
    { id: 'u2', property_id: 'demo-1', utility_type: 'water', payer_type: 'company', payer_name: null, notes: null, created_at: new Date().toISOString() },
    { id: 'u3', property_id: 'demo-1', utility_type: 'gas', payer_type: 'owner', payer_name: null, notes: null, created_at: new Date().toISOString() },
    { id: 'u4', property_id: 'demo-1', utility_type: 'arnona', payer_type: 'owner', payer_name: null, notes: null, created_at: new Date().toISOString() },
  ],
}

function dateLabel(value: string | null) {
  return value ? new Date(`${value}T12:00:00`).toLocaleDateString('he-IL') : 'לא הוגדר'
}

function PropertyModal({ property, owners, tenants, onClose, onSave }: { property: PropertyDetails | null; owners: Owner[]; tenants: Tenant[]; onClose: () => void; onSave: (draft: PropertyDraft) => Promise<void> }) {
  const [draft, setDraft] = useState<PropertyDraft>(() => property ? {
    id: property.id, name: property.name, address: property.address, city: property.city ?? '', owner_rent: property.owner_rent, notes: property.notes ?? '',
    owner: { id: property.owner.id, name: property.owner.name, phone: property.owner.phone, email: property.owner.email, notes: property.owner.notes },
    contacts: property.contacts.map(({ name, phone, role, notes }) => ({ name, phone, role, notes })),
    tenantRelations: property.tenants.map(relation => ({ tenant: { id: relation.tenant.id, name: relation.tenant.name, phone: relation.tenant.phone, email: relation.tenant.email, notes: relation.tenant.notes }, employee_count: relation.employee_count, rent_per_employee: relation.rent_per_employee, start_date: relation.start_date, end_date: relation.end_date, notes: relation.notes })),
    landlordContract: (() => { const c = property.contracts.find(c => c.contract_type === 'landlord'); return c ? { id: c.id, contract_start: c.contract_start, contract_end: c.contract_end, file_path: c.file_path, notes: c.notes } : null })(),
    tenantContracts: property.contracts.filter(c => c.contract_type === 'tenant').map(c => { const relation = property.tenants.find(r => r.id === c.property_tenant_id); return { id: c.id, property_tenant_id: relation?.tenant.id ?? c.property_tenant_id, contract_start: c.contract_start, contract_end: c.contract_end, file_path: c.file_path, notes: c.notes } }),
    utilities: defaultUtilities(property.utilities),
  } : {
    name: '', address: '', city: '', owner_rent: 0, notes: '', owner: { id: '', name: '', phone: '', email: '', notes: '' }, contacts: [],
    tenantRelations: [], landlordContract: null, tenantContracts: [],
    utilities: utilityTypes.map(utility_type => ({ utility_type, payer_type: 'owner' as const, payer_name: null, notes: null })),
  })
  const [busy, setBusy] = useState(false)
  const [landlordFile, setLandlordFile] = useState<File | null>(null)
  const [tenantFiles, setTenantFiles] = useState<Record<string, File>>({})

  const setOwner = (id: string) => {
    const owner = owners.find(item => item.id === id)
    setDraft({ ...draft, owner: owner ? { id: owner.id, name: owner.name, phone: owner.phone, email: owner.email, notes: owner.notes } : { id: '', name: '', phone: '', email: '', notes: '' } })
  }
  const addTenant = () => setDraft({ ...draft, tenantRelations: [...draft.tenantRelations, { tenant: { id: '', name: '', phone: '', email: '', notes: '' }, employee_count: 0, rent_per_employee: 0, start_date: new Date().toISOString().slice(0, 10), end_date: null, notes: null }] })
  const updateTenantRelation = (index: number, patch: Partial<PropertyDraft['tenantRelations'][number]>) => setDraft({ ...draft, tenantRelations: draft.tenantRelations.map((item, i) => i === index ? { ...item, ...patch } : item) })

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      let landlord = draft.landlordContract
      if (landlordFile) landlord = { ...(landlord ?? { id: '', contract_start: '', contract_end: null, file_path: null, notes: null }), file_path: await uploadContract(landlordFile, 'landlord') }
      const tenantContracts = [...draft.tenantContracts]
      for (const relation of draft.tenantRelations) {
        const relationKey = relation.tenant.id || relation.tenant.name
        const file = tenantFiles[relationKey]
        if (!file) continue
        const filePath = await uploadContract(file, 'tenant')
        const existingIndex = tenantContracts.findIndex(contract => contract.property_tenant_id === relationKey)
        const contract = { id: '', property_tenant_id: relationKey, contract_start: relation.start_date, contract_end: relation.end_date, file_path: filePath, notes: null }
        if (existingIndex >= 0) tenantContracts[existingIndex] = contract
        else tenantContracts.push(contract)
      }
      await onSave({ ...draft, landlordContract: landlord, tenantContracts })
    } catch (error) { alert(error instanceof Error ? error.message : 'שגיאה בשמירה') }
    finally { setBusy(false) }
  }

  const income = draft.tenantRelations.reduce((sum, relation) => sum + relation.employee_count * relation.rent_per_employee, 0)
  return <div className="modal-backdrop" onMouseDown={e => e.target === e.currentTarget && onClose()}><div className="modal" role="dialog">
    <div className="modal-header"><div><span className="eyebrow">פרטי נכס</span><h2>{property ? 'עריכת נכס' : 'הוספת נכס חדש'}</h2></div><button className="icon-button" onClick={onClose}><X size={20} /></button></div>
    <form onSubmit={submit}><div className="form-grid">
      <label className="field span-2"><span>שם הנכס *</span><input required value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })} /></label>
      <label className="field"><span>כתובת *</span><input required value={draft.address} onChange={e => setDraft({ ...draft, address: e.target.value })} /></label>
      <label className="field"><span>עיר *</span><input required value={draft.city} onChange={e => setDraft({ ...draft, city: e.target.value })} /></label>
      <section className="form-section span-2"><h3>בעל הדירה</h3></section>
      {owners.length > 0 && <label className="field span-2"><span>בחירת בעל דירה קיים</span><select value={draft.owner.id} onChange={e => setOwner(e.target.value)}><option value="">בעל דירה חדש</option>{owners.map(owner => <option key={owner.id} value={owner.id}>{owner.name}</option>)}</select></label>}
      <label className="field"><span>שם בעל הדירה *</span><input required value={draft.owner.name} onChange={e => setDraft({ ...draft, owner: { ...draft.owner, id: '', name: e.target.value } })} /></label>
      <label className="field"><span>טלפון בעל הדירה</span><input type="tel" value={draft.owner.phone ?? ''} onChange={e => setDraft({ ...draft, owner: { ...draft.owner, phone: e.target.value } })} /></label>
      <label className="field"><span>שכר דירה חודשי לבעלים</span><input type="number" min="0" value={draft.owner_rent} onChange={e => setDraft({ ...draft, owner_rent: Number(e.target.value) })} /></label>
      <label className="field"><span>אימייל בעל הדירה</span><input type="email" value={draft.owner.email ?? ''} onChange={e => setDraft({ ...draft, owner: { ...draft.owner, email: e.target.value } })} /></label>

      <section className="form-section span-2"><h3>חוזה מול בעל הדירה</h3></section>
      <label className="field"><span>מתאריך</span><input type="date" value={draft.landlordContract?.contract_start ?? ''} onChange={e => setDraft({ ...draft, landlordContract: { ...(draft.landlordContract ?? { id: '', contract_end: null, file_path: null, notes: null }), contract_start: e.target.value } })} /></label>
      <label className="field"><span>עד לתאריך</span><input type="date" value={draft.landlordContract?.contract_end ?? ''} onChange={e => setDraft({ ...draft, landlordContract: draft.landlordContract ? { ...draft.landlordContract, contract_end: e.target.value || null } : { id: '', contract_start: '', contract_end: e.target.value || null, file_path: null, notes: null } })} /></label>
      <label className="field span-2"><span>PDF חוזה מול בעל הדירה</span><input type="file" accept="application/pdf" onChange={e => setLandlordFile(e.target.files?.[0] ?? null)} />{draft.landlordContract?.file_path && <a className="drive-link" href={draft.landlordContract.file_path} target="_blank">צפייה בקובץ הנוכחי</a>}</label>

      <section className="form-section span-2"><h3>חיובים ואחריות השירותים</h3></section>
      {draft.utilities.map((utility, index) => <label className="field" key={utility.utility_type}><span>{utilityLabels[utility.utility_type]} - מי משלם?</span><select value={utility.payer_type} onChange={e => setDraft({ ...draft, utilities: draft.utilities.map((item, i) => i === index ? { ...item, payer_type: e.target.value as typeof item.payer_type } : item) })}><option value="owner">בעל הדירה</option><option value="tenant">הלקוח</option><option value="company">חברת PERRY</option><option value="other">אחר</option></select></label>)}

      <section className="form-section span-2"><h3>אישי קשר בנכס</h3></section>
      {draft.contacts.map((contact, index) => <div className="contact-row span-2" key={index}><input aria-label="שם איש קשר" value={contact.name} onChange={e => setDraft({ ...draft, contacts: draft.contacts.map((c, i) => i === index ? { ...c, name: e.target.value } : c) })} placeholder="שם איש קשר" /><input aria-label="טלפון איש קשר" value={contact.phone ?? ''} onChange={e => setDraft({ ...draft, contacts: draft.contacts.map((c, i) => i === index ? { ...c, phone: e.target.value } : c) })} placeholder="טלפון" /><button type="button" onClick={() => setDraft({ ...draft, contacts: draft.contacts.filter((_, i) => i !== index) })}>הסר</button></div>)}
      <button type="button" className="button secondary span-2" onClick={() => setDraft({ ...draft, contacts: [...draft.contacts, { name: '', phone: '', role: 'איש קשר', notes: null }] })}><Plus size={16} />הוסף איש קשר</button>

      <section className="form-section span-2"><h3>לקוח וחוזה מול לקוח</h3></section>
      {draft.tenantRelations.map((relation, index) => <div className="tenant-form span-2" key={index}>
        {tenants.length > 0 && <label className="tenant-field"><span>לקוח קיים</span><select value={relation.tenant.id} onChange={e => { const tenant = tenants.find(t => t.id === e.target.value); if (tenant) updateTenantRelation(index, { tenant: { id: tenant.id, name: tenant.name, phone: tenant.phone, email: tenant.email, notes: tenant.notes } }) }}><option value="">לקוח חדש</option>{tenants.map(tenant => <option key={tenant.id} value={tenant.id}>{tenant.name}</option>)}</select></label>}
        <label className="tenant-field"><span>שם הלקוח *</span><input required value={relation.tenant.name} onChange={e => updateTenantRelation(index, { tenant: { ...relation.tenant, id: '', name: e.target.value } })} placeholder="שם הלקוח" /></label>
        <label className="tenant-field"><span>טלפון לקוח</span><input type="tel" value={relation.tenant.phone ?? ''} onChange={e => updateTenantRelation(index, { tenant: { ...relation.tenant, phone: e.target.value } })} placeholder="050-0000000" /></label>
        <label className="tenant-field"><span>אימייל לקוח</span><input type="email" value={relation.tenant.email ?? ''} onChange={e => updateTenantRelation(index, { tenant: { ...relation.tenant, email: e.target.value } })} /></label>
        <label className="tenant-field"><span>מספר עובדים</span><input type="number" min="0" value={relation.employee_count} onChange={e => updateTenantRelation(index, { employee_count: Number(e.target.value) })} placeholder="לדוגמה: 3" /></label>
        <label className="tenant-field"><span>תשלום חודשי לכל עובד</span><input type="number" min="0" value={relation.rent_per_employee} onChange={e => updateTenantRelation(index, { rent_per_employee: Number(e.target.value) })} placeholder="1500" /></label>
        <div className="tenant-payment-preview"><span>סה״כ תשלום חודשי</span><b>{CURRENCY.format(relation.employee_count * relation.rent_per_employee)}</b><small>{relation.employee_count} עובדים × {CURRENCY.format(relation.rent_per_employee)}</small></div>
        <label className="tenant-field"><span>תקופת חוזה - מתאריך</span><input type="date" value={relation.start_date} onChange={e => updateTenantRelation(index, { start_date: e.target.value })} /></label>
        <label className="tenant-field"><span>תקופת חוזה - עד לתאריך</span><input type="date" value={relation.end_date ?? ''} onChange={e => updateTenantRelation(index, { end_date: e.target.value || null })} /></label>
        <label className="tenant-contract-upload span-2"><span>PDF חוזה מול הלקוח</span><input type="file" accept="application/pdf" onChange={e => { const file = e.target.files?.[0]; if (file) setTenantFiles({ ...tenantFiles, [relation.tenant.id || relation.tenant.name]: file }) }} /></label>
        <button type="button" className="tenant-remove" onClick={() => setDraft({ ...draft, tenantRelations: draft.tenantRelations.filter((_, i) => i !== index) })}>הסר לקוח</button>
      </div>)}
      <button type="button" className="button secondary span-2" onClick={addTenant}><Plus size={16} />הוסף לקוח</button>

      <label className="field span-2"><span>הערות</span><textarea rows={3} value={draft.notes} onChange={e => setDraft({ ...draft, notes: e.target.value })} /></label>
    </div>
    <div className="profit-preview"><div><span>הכנסה חודשית</span><b>{CURRENCY.format(income)}</b></div><div><span>שכר לבעלים</span><b>{CURRENCY.format(draft.owner_rent)}</b></div><div className="profit-result"><span>רווח ברוטו</span><b>{CURRENCY.format(income - draft.owner_rent)}</b></div></div>
    <div className="modal-actions"><button type="button" className="button secondary" onClick={onClose}>ביטול</button><button type="submit" className="button primary" disabled={busy}><Plus size={18} />{busy ? 'שומר...' : 'שמור נכס'}</button></div></form>
  </div></div>
}

export default function App() {
  const [properties, setProperties] = useState<PropertyDetails[]>([demoProperty])
  const [owners, setOwners] = useState<Owner[]>([])
  const [tenants, setTenants] = useState<Tenant[]>([])
  const [search, setSearch] = useState('')
  const [filterOpen, setFilterOpen] = useState(false)
  const [filters, setFilters] = useState({ tenant: '', owner: '', name: '', city: '' })
  const [modalProperty, setModalProperty] = useState<PropertyDetails | null | undefined>(undefined)
  const [loading, setLoading] = useState(false)
  const [activeTab, setActiveTab] = useState<'properties' | 'tenants' | 'owners' | 'contracts'>('properties')

  async function refresh() {
    if (!isSupabaseConfigured) return
    setLoading(true)
    try { const [items, ownerItems, tenantItems] = await Promise.all([listProperties(), listOwners(), listTenants()]); setProperties(items); setOwners(ownerItems); setTenants(tenantItems) } catch (error) { alert(error instanceof Error ? error.message : 'שגיאת טעינה') } finally { setLoading(false) }
  }
  useEffect(() => { void refresh() }, [])

  const normalize = (value: string) => value.trim().toLocaleLowerCase('he')
  const filtered = properties.filter(property => {
    const haystack = normalize(`${property.name} ${property.address} ${property.city ?? ''} ${property.owner.name} ${property.tenants.map(r => r.tenant.name).join(' ')}`)
    return (!search || haystack.includes(normalize(search)))
      && (!filters.tenant || property.tenants.some(r => normalize(r.tenant.name).includes(normalize(filters.tenant))))
      && (!filters.owner || normalize(property.owner.name).includes(normalize(filters.owner)))
      && (!filters.name || normalize(property.name).includes(normalize(filters.name)))
      && (!filters.city || normalize(property.city ?? '').includes(normalize(filters.city)))
  })

  const totals = useMemo(() => properties.reduce((acc, property) => { acc.income += monthlyTenantIncome(property); acc.expense += Number(property.owner_rent); return acc }, { income: 0, expense: 0 }), [properties])

  async function handleSave(draft: PropertyDraft) {
    if (isSupabaseConfigured) { await saveProperty(draft); await refresh(); }
    else {
      const local: PropertyDetails = { id: draft.id ?? `local-${Date.now()}`, owner_id: draft.owner.id || `local-owner-${Date.now()}`, name: draft.name, address: draft.address, city: draft.city, owner_rent: draft.owner_rent, notes: draft.notes, created_at: new Date().toISOString(), owner: { id: draft.owner.id || 'local-owner', name: draft.owner.name, phone: draft.owner.phone, email: draft.owner.email, notes: draft.owner.notes, created_at: new Date().toISOString() }, contacts: draft.contacts.map((c, i) => ({ id: `local-contact-${i}`, property_id: '', name: c.name, phone: c.phone, role: c.role, notes: c.notes, created_at: new Date().toISOString() })), tenants: draft.tenantRelations.map((r, i) => ({ id: `local-relation-${i}`, property_id: '', tenant_id: r.tenant.id || `local-tenant-${i}`, tenant: { id: r.tenant.id || `local-tenant-${i}`, name: r.tenant.name, phone: r.tenant.phone, email: r.tenant.email, notes: r.tenant.notes, created_at: new Date().toISOString() }, employee_count: r.employee_count, rent_per_employee: r.rent_per_employee, start_date: r.start_date, end_date: r.end_date, notes: r.notes, created_at: new Date().toISOString() })), contracts: draft.landlordContract ? [{ id: 'local-landlord', property_id: '', property_tenant_id: null, contract_type: 'landlord', file_path: draft.landlordContract.file_path, contract_start: draft.landlordContract.contract_start, contract_end: draft.landlordContract.contract_end, notes: draft.landlordContract.notes, created_at: new Date().toISOString() }] : [], utilities: draft.utilities.map((u, i) => ({ id: `local-u-${i}`, property_id: '', utility_type: u.utility_type, payer_type: u.payer_type, payer_name: u.payer_name, notes: u.notes, created_at: new Date().toISOString() })) }
      setProperties(current => draft.id ? current.map(p => p.id === draft.id ? local : p) : [local, ...current])
    }
    setModalProperty(undefined)
  }

  async function handleDelete(property: PropertyDetails) { if (!confirm(`למחוק את "${property.name}"?`)) return; try { if (isSupabaseConfigured) await deleteProperty(property.id); setProperties(items => items.filter(item => item.id !== property.id)) } catch (error) { alert(error instanceof Error ? error.message : 'שגיאה במחיקה') } }

  const ownerCards = new Map<string, Owner & { properties: PropertyDetails[] }>()
  properties.forEach(property => {
    const existing = ownerCards.get(property.owner.id)
    ownerCards.set(property.owner.id, { ...property.owner, properties: existing ? [...existing.properties, property] : [property] })
  })
  const tenantCards = new Map<string, Tenant & { relations: (PropertyDetails['tenants'][number] & { property: PropertyDetails })[] }>()
  properties.forEach(property => property.tenants.forEach(relation => {
    const existing = tenantCards.get(relation.tenant.id)
    tenantCards.set(relation.tenant.id, { ...relation.tenant, relations: existing ? [...existing.relations, { ...relation, property }] : [{ ...relation, property }] })
  }))
  const contractCards = properties.flatMap(property => property.contracts.map(contract => ({ contract, property })))
  const normalizedSearch = normalize(search)
  const filteredOwners = [...ownerCards.values()].filter(owner => !normalizedSearch || normalize(`${owner.name} ${owner.phone ?? ''} ${owner.email ?? ''}`).includes(normalizedSearch))
  const filteredTenants = [...tenantCards.values()].filter(tenant => !normalizedSearch || normalize(`${tenant.name} ${tenant.phone ?? ''} ${tenant.email ?? ''}`).includes(normalizedSearch))
  const filteredContracts = contractCards.filter(({ contract, property }) => !normalizedSearch || normalize(`${contract.contract_type} ${property.name} ${property.address} ${property.owner.name}`).includes(normalizedSearch))

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark">P</div><div><b>PERRY</b><span>ניהול נכסים</span></div></div>
      <nav>
        <button className={`nav-item ${activeTab === 'properties' ? 'active' : ''}`} onClick={() => setActiveTab('properties')}><Building2 size={20} />נכסים</button>
        <button className={`nav-item ${activeTab === 'tenants' ? 'active' : ''}`} onClick={() => setActiveTab('tenants')}><Users size={20} />לקוחות</button>
        <button className={`nav-item ${activeTab === 'owners' ? 'active' : ''}`} onClick={() => setActiveTab('owners')}><Phone size={20} />בעלי דירות</button>
        <button className={`nav-item ${activeTab === 'contracts' ? 'active' : ''}`} onClick={() => setActiveTab('contracts')}><CalendarDays size={20} />חוזים</button>
      </nav>
      <div className="sidebar-footer"><div className="avatar">P</div><div><b>PERRY אילה שלוחה</b><span>מנהל מערכת</span></div></div>
    </aside>
    <main>
      <header className="topbar"><div><span className="eyebrow">מבט על</span><h1>{activeTab === 'properties' ? 'נכסים וחוזים' : activeTab === 'tenants' ? 'לקוחות' : activeTab === 'owners' ? 'בעלי דירות' : 'חוזים'}</h1></div>{activeTab === 'properties' && <button className="button primary" onClick={() => setModalProperty(null)}><Plus size={19} />נכס חדש</button>}</header>
      {activeTab === 'properties' && <section className="summary-grid"><div className="summary-card"><div className="summary-icon purple"><Building2 size={22} /></div><div><span>סה״כ נכסים</span><b>{properties.length}</b></div></div><div className="summary-card"><div className="summary-icon green"><CircleDollarSign size={22} /></div><div><span>הכנסה חודשית</span><b>{CURRENCY.format(totals.income)}</b></div></div><div className="summary-card"><div className="summary-icon orange"><CircleDollarSign size={22} /></div><div><span>רווח ברוטו</span><b>{CURRENCY.format(totals.income - totals.expense)}</b></div></div></section>}
      <section className="properties-section">
        <div className="section-toolbar"><div className="search"><Search size={18} /><input value={search} onChange={e => setSearch(e.target.value)} placeholder={activeTab === 'properties' ? 'חיפוש נכסים' : 'חיפוש'} /></div>{activeTab === 'properties' && <><button className={`filter-button ${filterOpen ? 'active' : ''}`} onClick={() => setFilterOpen(open => !open)}><Filter size={18} />סינון</button>{filterOpen && <div className="filter-panel"><label><span>שם הלקוח</span><input value={filters.tenant} onChange={e => setFilters({ ...filters, tenant: e.target.value })} /></label><label><span>שם בעל הדירה</span><input value={filters.owner} onChange={e => setFilters({ ...filters, owner: e.target.value })} /></label><label><span>שם הנכס</span><input value={filters.name} onChange={e => setFilters({ ...filters, name: e.target.value })} /></label><label><span>עיר</span><input value={filters.city} onChange={e => setFilters({ ...filters, city: e.target.value })} /></label><button onClick={() => setFilters({ tenant: '', owner: '', name: '', city: '' })}>ניקוי מסננים</button></div>}</>}</div>
        {loading && <div className="loading-state">טוען נתונים...</div>}
        {activeTab === 'properties' && <div className="cards-grid">{filtered.map(property => { const landlordContract = property.contracts.find(c => c.contract_type === 'landlord'); const income = monthlyTenantIncome(property); const profit = monthlyGrossProfit(property); return <article className="property-card" key={property.id}><div className="card-header"><div className="property-icon"><Building2 size={22} /></div><div className="card-actions"><button title="עריכה" onClick={() => setModalProperty(property)}><Pencil size={16} /></button><button title="מחיקה" onClick={() => handleDelete(property)}><Trash2 size={16} /></button></div></div><h2>{property.name}</h2><p className="address">{property.address}{property.city ? `, ${property.city}` : ''}</p>
          <div className="contract-block"><div className="block-title"><span><Building2 size={17} />בעל הדירה</span><b>{property.owner.name}</b></div>{property.owner.phone && <div className="date-row"><Phone size={15} /><span>{property.owner.phone}</span></div>}<div className="info-row"><span>תשלום חודשי לבעלים</span><strong>{CURRENCY.format(property.owner_rent)}<small>/חודש</small></strong></div>{property.contacts.map(contact => <div className="date-row" key={contact.id}><Users size={15} /><span>{contact.name}{contact.phone ? ` · ${contact.phone}` : ''}</span></div>)}</div>
          <div className="contract-block"><div className="block-title"><span><CalendarDays size={17} />חוזה מול בעל הדירה</span>{landlordContract && <b>{dateLabel(landlordContract.contract_start)} — {dateLabel(landlordContract.contract_end)}</b>}</div>{landlordContract?.file_path && <a className="pdf-link" href={landlordContract.file_path} target="_blank"><Download size={15} />צפייה ב-PDF</a>}<div className="utilities">{property.utilities.map(u => <span key={u.utility_type}>{utilityLabels[u.utility_type]}: <b>{payerLabels[u.payer_type]}</b></span>)}</div></div>
          <div className="contract-block tenant"><div className="block-title"><span><Users size={17} />חוזה מול לקוח</span><b>{property.tenants.length} לקוחות</b></div>{property.tenants.map(relation => { const tenantContract = property.contracts.find(c => c.contract_type === 'tenant' && c.property_tenant_id === relation.id); return <div className="tenant-line" key={relation.id}><div><b>{relation.tenant.name}</b><span>{relation.employee_count} עובדים × {CURRENCY.format(relation.rent_per_employee)}</span>{tenantContract?.file_path && <a className="pdf-link" href={tenantContract.file_path} target="_blank"><Download size={15} />PDF</a>}</div><strong>{CURRENCY.format(relation.employee_count * relation.rent_per_employee)}<small>/חודש</small></strong></div> })}</div>
          <div className="profit-row"><span>רווח ברוטו לחברה</span><b>{CURRENCY.format(profit)}</b></div><div className="income-note">הכנסה חודשית פעילה: {CURRENCY.format(income)}</div></article> })}</div>}
        {activeTab === 'tenants' && <div className="cards-grid">{filteredTenants.map(tenant => <article className="entity-card" key={tenant.id}><div className="entity-icon"><Users size={22} /></div><h2>{tenant.name}</h2>{tenant.phone && <div className="detail-line"><Phone size={15} /><span>{tenant.phone}</span></div>}{tenant.email && <p className="address">{tenant.email}</p>}<div className="entity-properties">{tenant.relations.map(relation => <div key={relation.id}><b>{relation.property.name}</b><span>{relation.employee_count} עובדים × {CURRENCY.format(relation.rent_per_employee)} = {CURRENCY.format(relation.employee_count * relation.rent_per_employee)} לחודש</span><small>{dateLabel(relation.start_date)} — {dateLabel(relation.end_date)}</small></div>)}</div></article>)}</div>}
        {activeTab === 'owners' && <div className="cards-grid">{filteredOwners.map(owner => <article className="entity-card" key={owner.id}><div className="entity-icon"><Building2 size={22} /></div><h2>{owner.name}</h2>{owner.phone && <div className="detail-line"><Phone size={15} /><span>{owner.phone}</span></div>}{owner.email && <p className="address">{owner.email}</p>}<div className="entity-properties">{owner.properties.map(property => <div key={property.id}><b>{property.name}</b><span>{property.address}{property.city ? `, ${property.city}` : ''}</span><strong>{CURRENCY.format(property.owner_rent)} לחודש</strong></div>)}</div></article>)}</div>}
        {activeTab === 'contracts' && <div className="cards-grid">{filteredContracts.map(({ contract, property }) => <article className="entity-card contract-card" key={contract.id}><div className="entity-icon"><CalendarDays size={22} /></div><div className="contract-type">{contract.contract_type === 'landlord' ? 'חוזה מול בעל הדירה' : 'חוזה מול לקוח'}</div><h2>{property.name}</h2><p className="address">{contract.contract_type === 'landlord' ? property.owner.name : property.tenants.find(r => r.id === contract.property_tenant_id)?.tenant.name ?? 'לקוח'}</p><div className="detail-line"><CalendarDays size={15} /><span>{dateLabel(contract.contract_start)} — {dateLabel(contract.contract_end)}</span></div>{contract.file_path && <a className="pdf-link" href={contract.file_path} target="_blank"><Download size={15} />צפייה או הורדה ב-PDF</a>}<p className="contract-notes">{contract.notes ?? 'ללא הערות נוספות'}</p></article>)}</div>}
        {((activeTab === 'properties' && filtered.length === 0) || (activeTab === 'tenants' && filteredTenants.length === 0) || (activeTab === 'owners' && filteredOwners.length === 0) || (activeTab === 'contracts' && filteredContracts.length === 0)) && <div className="empty-state"><Building2 size={38} /><h3>לא נמצאו פריטים</h3><p>נסה לחפש או להוסיף פרטים חדשים</p></div>}
      </section>
    </main>
    {modalProperty !== undefined && <PropertyModal property={modalProperty} owners={owners} tenants={tenants} onClose={() => setModalProperty(undefined)} onSave={handleSave} />}
  </div>
}
