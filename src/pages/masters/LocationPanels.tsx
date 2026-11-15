import { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, RefreshCw } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { useAuth } from '../../auth/AuthContext';
import {
  masterApi,
  type Branch,
  type BranchWriteInput,
  type Warehouse,
  type WarehouseWriteInput,
} from '../../masters/api';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice } from '../setup/setupUi';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import { SpreadsheetGrid } from '../../components/ui/SpreadsheetGrid';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';

export function BranchPanel() {
  const { locale } = usePreferences();
  const auth = useAuth();
  const companyId = auth.activeCompany?.id ?? '';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const canManage = auth.hasCompanyPermission('MANAGE_MASTERS_AND_COA');

  const [branches, setBranches] = useState<Branch[]>([]);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({
    code: '',
    nameEn: '',
    nameBn: '',
    address: '',
    bin: '',
    isPrincipal: false,
  });

  const [statusTarget, setStatusTarget] = useState<Branch | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusReasonError, setStatusReasonError] = useState<string | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const result = await masterApi.branches(companyId, includeInactive);
      setBranches(result.branches);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, includeInactive]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setError(null);
    try {
      const input: BranchWriteInput = {
        code: form.code,
        nameEn: form.nameEn,
        nameBn: form.nameBn || null,
        address: form.address || null,
        bin: form.bin || null,
        isPrincipal: form.isPrincipal,
      };
      if (editingId) await masterApi.updateBranch(companyId, editingId, input);
      else await masterApi.createBranch(companyId, input);
      setNotice(L('Branch saved.', 'শাখা সংরক্ষিত হয়েছে।'));
      setFormOpen(false);
      setEditingId(null);
      setForm({ code: '', nameEn: '', nameBn: '', address: '', bin: '', isPrincipal: false });
      await load();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    }
  };

  const changeStatus = (branch: Branch) => {
    setStatusTarget(branch);
    setStatusReason('');
    setStatusReasonError(null);
  };

  const executeStatusChange = async () => {
    if (!statusTarget) return;
    const trimmed = statusReason.trim();
    if (trimmed.length < 3 || trimmed.length > 500) {
      setStatusReasonError(L('Enter a reason between 3 and 500 characters.', '৩ থেকে ৫০০ অক্ষরের মধ্যে একটি কারণ লিখুন।'));
      return;
    }
    const deactivating = statusTarget.status === 'ACTIVE';
    setConfirmLoading(true);
    setError(null);
    try {
      if (deactivating) await masterApi.deactivateBranch(companyId, statusTarget.id, trimmed);
      else await masterApi.reactivateBranch(companyId, statusTarget.id, trimmed);
      setNotice(deactivating ? L('Branch deactivated.', 'শাখা নিষ্ক্রিয় হয়েছে।') : L('Branch reactivated.', 'শাখা পুনরায় সক্রিয় হয়েছে।'));
      setStatusTarget(null);
      setStatusReason('');
      await load();
    } catch (caught) {
      setError(apiErrorMessage(caught));
      setStatusTarget(null);
    } finally {
      setConfirmLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold text-ql-ink">{L('Branches', 'শাখা')}</h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L('Branches map warehouses to a location. A principal branch is optional but only one can be active.', 'শাখা গুদামকে অবস্থানের সঙ্গে যুক্ত করে। প্রধান শাখা ঐচ্ছিক, তবে একটির বেশি সক্রিয় থাকতে পারে না।')}
          </p>
        </div>
        {canManage ? (
          <button type="button" onClick={() => { setEditingId(null); setForm({ code: '', nameEn: '', nameBn: '', address: '', bin: '', isPrincipal: false }); setFormOpen((open) => !open); }} className="ql-btn ql-btn-primary min-h-10 text-[13px]">
            <Plus size={15} /> {L('New branch', 'নতুন শাখা')}
          </button>
        ) : null}
      </div>
      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}
      {formOpen ? (
        <SpreadsheetGrid
          locale={locale}
          title={editingId ? L('Edit Branch Row', 'শাখা সম্পাদনা') : L('New Branch Entry Sheet', 'নতুন শাখা এন্ট্রি শিট')}
          subtitle={L('Enter branch code, names, BIN and address inline', 'কোড, নাম, বিআইএন ও ঠিকানা এক সারিতে লিখুন')}
          toolbarRight={
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => void save()} className="ql-btn ql-btn-primary px-3 py-1.5 text-[12.5px]">
                {L('Save branch', 'শাখা সংরক্ষণ')}
              </button>
              <button type="button" onClick={() => setFormOpen(false)} className="ql-btn ql-btn-secondary px-3 py-1.5 text-[12.5px]">
                {L('Cancel', 'বাতিল')}
              </button>
            </div>
          }
        >
          <table className="ql-sheet min-w-[920px]">
            <thead>
              <tr>
                <th style={{ width: '110px' }}>{L('Code *', 'কোড *')}</th>
                <th style={{ minWidth: '180px' }}>{L('English name *', 'ইংরেজি নাম *')}</th>
                <th style={{ minWidth: '170px' }}>{L('Bangla name', 'বাংলা নাম')}</th>
                <th style={{ width: '150px' }}>{L('BIN', 'বিআইএন')}</th>
                <th style={{ minWidth: '210px' }}>{L('Address', 'ঠিকানা')}</th>
                <th className="text-center" style={{ width: '100px' }}>{L('Principal', 'প্রধান')}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <input
                    className="ql-sheet-input ql-num"
                    aria-label={L('Code', 'কোড')}
                    value={form.code}
                    onChange={(event) => setForm({ ...form, code: event.target.value })}
                    maxLength={32}
                    placeholder="DHK-01"
                  />
                </td>
                <td>
                  <input
                    className="ql-sheet-input"
                    aria-label={L('English name', 'ইংরেজি নাম')}
                    value={form.nameEn}
                    onChange={(event) => setForm({ ...form, nameEn: event.target.value })}
                    maxLength={200}
                    placeholder={L('Dhaka Head Office', 'ঢাকা প্রধান কার্যালয়')}
                  />
                </td>
                <td>
                  <input
                    className="ql-sheet-input"
                    aria-label={L('Bangla name', 'বাংলা নাম')}
                    value={form.nameBn}
                    onChange={(event) => setForm({ ...form, nameBn: event.target.value })}
                    maxLength={200}
                  />
                </td>
                <td>
                  <input
                    className="ql-sheet-input ql-num"
                    aria-label={L('BIN', 'বিআইএন')}
                    value={form.bin}
                    onChange={(event) => setForm({ ...form, bin: event.target.value })}
                    maxLength={32}
                    placeholder="13-digit BIN"
                  />
                </td>
                <td>
                  <input
                    className="ql-sheet-input"
                    aria-label={L('Address', 'ঠিকানা')}
                    value={form.address}
                    onChange={(event) => setForm({ ...form, address: event.target.value })}
                    maxLength={500}
                  />
                </td>
                <td className="text-center">
                  <input
                    type="checkbox"
                    aria-label={L('Principal branch', 'প্রধান শাখা')}
                    checked={form.isPrincipal}
                    onChange={(event) => setForm({ ...form, isPrincipal: event.target.checked })}
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </SpreadsheetGrid>
      ) : null}
      <DataTableContainer
        header={
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-[13px] font-medium text-ql-ink">
              <input type="checkbox" checked={includeInactive} onChange={(event) => setIncludeInactive(event.target.checked)} />
              {L('Include inactive', 'নিষ্ক্রিয় সহ')}
            </label>
            <button type="button" onClick={() => void load()} className="ql-btn ql-btn-secondary min-h-10 text-[13px]"><RefreshCw size={14} className={loading ? 'animate-spin' : ''} />{L('Refresh', 'রিফ্রেশ')}</button>
          </div>
        }
      >
        <table className="ql-table w-full min-w-[760px] text-left text-[13px]">
          <caption className="sr-only">{L('Branches register', 'শাখা নিবন্ধন')}</caption>
          <thead>
            <tr>
              <th scope="col">{L('Code', 'কোড')}</th>
              <th scope="col">{L('Name', 'নাম')}</th>
              <th scope="col">{L('BIN', 'বিআইএন')}</th>
              <th scope="col">{L('Principal', 'প্রধান')}</th>
              <th scope="col">{L('Status', 'অবস্থা')}</th>
              <th scope="col" className="text-right">{L('Actions', 'কার্যক্রম')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && branches.length === 0 ? (
              Array.from({ length: 3 }).map((_, idx) => (
                <tr key={`skeleton-${idx}`}>
                  <td colSpan={6} className="py-3">
                    <div className="ql-skeleton h-5 w-full" />
                  </td>
                </tr>
              ))
            ) : branches.length === 0 ? (
              <tr><td colSpan={6} className="px-3 py-8 text-center text-[13px] text-ql-ink-muted">{L('No branches found.', 'কোনো শাখা পাওয়া যায়নি।')}</td></tr>
            ) : branches.map((branch) => (
              <tr key={branch.id}>
                <td className="ql-num text-[12px] text-ql-ink">{branch.code}</td>
                <td><p className="font-semibold text-ql-ink">{branch.nameEn}</p>{branch.nameBn ? <p className="text-[12px] text-ql-ink-muted">{branch.nameBn}</p> : null}</td>
                <td className="ql-num text-[12px] text-ql-ink-muted">{branch.bin || '—'}</td>
                <td>{branch.isPrincipal ? L('Yes', 'হ্যাঁ') : '—'}</td>
                <td><span className={branch.status === 'ACTIVE' ? 'ql-badge ql-badge-success' : 'ql-badge ql-badge-neutral'}>{humanizeEnumLabel(branch.status, locale)}</span></td>
                <td>
                  <div className="flex justify-end gap-1.5">
                    {canManage ? <button type="button" onClick={() => { setEditingId(branch.id); setForm({ code: branch.code, nameEn: branch.nameEn, nameBn: branch.nameBn ?? '', address: branch.address ?? '', bin: branch.bin ?? '', isPrincipal: branch.isPrincipal }); setFormOpen(true); }} className="ql-btn ql-btn-secondary ql-btn-sm"><Pencil size={12} />{L('Edit', 'সম্পাদনা')}</button> : null}
                    {canManage ? <button type="button" onClick={() => changeStatus(branch)} className="ql-btn ql-btn-secondary ql-btn-sm">{branch.status === 'ACTIVE' ? L('Deactivate', 'নিষ্ক্রিয়') : L('Reactivate', 'সক্রিয়')}</button> : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTableContainer>

      <ConfirmDialog
        open={statusTarget !== null}
        onCancel={() => {
          setStatusTarget(null);
          setStatusReason('');
          setStatusReasonError(null);
        }}
        onConfirm={() => void executeStatusChange()}
        locale={locale}
        loading={confirmLoading}
        confirmDisabled={statusReason.trim().length < 3}
        tone={statusTarget?.status === 'ACTIVE' ? 'danger' : 'brand'}
        title={
          statusTarget?.status === 'ACTIVE'
            ? L('Deactivate branch?', 'শাখা নিষ্ক্রিয় করবেন?')
            : L('Reactivate branch?', 'শাখা পুনরায় সক্রিয় করবেন?')
        }
        description={
          statusTarget
            ? statusTarget.status === 'ACTIVE'
              ? L(`Deactivate branch ${statusTarget.code}? Reassign its warehouses first.`, `শাখা ${statusTarget.code} নিষ্ক্রিয় করবেন? আগে এর গুদামগুলো পুনর্বিন্যাস করুন।`)
              : L(`Reactivate branch ${statusTarget.code}?`, `শাখা ${statusTarget.code} পুনরায় সক্রিয় করবেন?`)
            : undefined
        }
        confirmLabel={statusTarget?.status === 'ACTIVE' ? L('Deactivate', 'নিষ্ক্রিয়') : L('Reactivate', 'সক্রিয়')}
      >
        <Field label={L('Reason (3–500 characters)', 'কারণ (৩–৫০০ অক্ষর)')} required>
          <textarea
            rows={2}
            value={statusReason}
            onChange={(event) => {
              setStatusReason(event.target.value);
              if (statusReasonError) setStatusReasonError(null);
            }}
            className={INPUT_CLASS}
            maxLength={500}
            placeholder={L('State why this branch status is changing…', 'কেন এই শাখার অবস্থা পরিবর্তন হচ্ছে লিখুন…')}
          />
          {statusReasonError ? (
            <p role="alert" className="mt-1 text-[12px] font-medium text-ql-danger">{statusReasonError}</p>
          ) : null}
        </Field>
      </ConfirmDialog>
    </div>
  );
}

export function WarehousePanel() {
  const { locale } = usePreferences();
  const auth = useAuth();
  const companyId = auth.activeCompany?.id ?? '';
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const canManage = auth.hasCompanyPermission('MANAGE_MASTERS_AND_COA');

  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ branchId: '', code: '', nameEn: '', nameBn: '', address: '' });

  const [statusTarget, setStatusTarget] = useState<Warehouse | null>(null);
  const [statusReason, setStatusReason] = useState('');
  const [statusReasonError, setStatusReasonError] = useState<string | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setError(null);
    try {
      const [warehouseResult, branchResult] = await Promise.all([
        masterApi.warehouses(companyId, { includeInactive }),
        masterApi.branches(companyId, false),
      ]);
      setWarehouses(warehouseResult.warehouses);
      setBranches(branchResult.branches);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, [companyId, includeInactive]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setError(null);
    try {
      const input: WarehouseWriteInput = {
        branchId: form.branchId || null,
        code: form.code,
        nameEn: form.nameEn,
        nameBn: form.nameBn || null,
        address: form.address || null,
      };
      if (editingId) await masterApi.updateWarehouse(companyId, editingId, input);
      else await masterApi.createWarehouse(companyId, input);
      setNotice(L('Warehouse saved.', 'গুদাম সংরক্ষিত হয়েছে।'));
      setFormOpen(false);
      setEditingId(null);
      setForm({ branchId: '', code: '', nameEn: '', nameBn: '', address: '' });
      await load();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    }
  };

  const changeStatus = (warehouse: Warehouse) => {
    setStatusTarget(warehouse);
    setStatusReason('');
    setStatusReasonError(null);
  };

  const executeStatusChange = async () => {
    if (!statusTarget) return;
    const trimmed = statusReason.trim();
    if (trimmed.length < 3 || trimmed.length > 500) {
      setStatusReasonError(L('Enter a reason between 3 and 500 characters.', '৩ থেকে ৫০০ অক্ষরের মধ্যে একটি কারণ লিখুন।'));
      return;
    }
    const deactivating = statusTarget.status === 'ACTIVE';
    setConfirmLoading(true);
    setError(null);
    try {
      if (deactivating) await masterApi.deactivateWarehouse(companyId, statusTarget.id, trimmed);
      else await masterApi.reactivateWarehouse(companyId, statusTarget.id, trimmed);
      setNotice(deactivating ? L('Warehouse deactivated.', 'গুদাম নিষ্ক্রিয় হয়েছে।') : L('Warehouse reactivated.', 'গুদাম পুনরায় সক্রিয় হয়েছে।'));
      setStatusTarget(null);
      setStatusReason('');
      await load();
    } catch (caught) {
      setError(apiErrorMessage(caught));
      setStatusTarget(null);
    } finally {
      setConfirmLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-semibold text-ql-ink">{L('Warehouses', 'গুদাম')}</h2>
          <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ql-ink-muted">
            {L('Stock is held by warehouse. Every movement names its warehouse; transfers move value at the source weighted-average cost.', 'স্টক গুদামভিত্তিক। প্রতিটি মুভমেন্টে গুদাম উল্লেখ থাকে; স্থানান্তরে উৎসের ভারিত গড় ব্যয়ে মূল্য যায়।')}
          </p>
        </div>
        {canManage ? (
          <button type="button" onClick={() => { setEditingId(null); setForm({ branchId: '', code: '', nameEn: '', nameBn: '', address: '' }); setFormOpen((open) => !open); }} className="ql-btn ql-btn-primary min-h-10 text-[13px]"><Plus size={15} />{L('New warehouse', 'নতুন গুদাম')}</button>
        ) : null}
      </div>
      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <Notice message={notice} tone="success" /> : null}
      {formOpen ? (
        <SpreadsheetGrid
          locale={locale}
          title={editingId ? L('Edit Warehouse Row', 'গুদাম সম্পাদনা') : L('New Warehouse Entry Sheet', 'নতুন গুদাম এন্ট্রি শিট')}
          subtitle={L('Map warehouse code, branch and address in one sheet row', 'গুদাম কোড, শাখা ও ঠিকানা এক সারিতে লিখুন')}
          toolbarRight={
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => void save()} className="ql-btn ql-btn-primary px-3 py-1.5 text-[12.5px]">
                {L('Save warehouse', 'গুদাম সংরক্ষণ')}
              </button>
              <button type="button" onClick={() => setFormOpen(false)} className="ql-btn ql-btn-secondary px-3 py-1.5 text-[12.5px]">
                {L('Cancel', 'বাতিল')}
              </button>
            </div>
          }
        >
          <table className="ql-sheet min-w-[880px]">
            <thead>
              <tr>
                <th style={{ width: '190px' }}>{L('Branch', 'শাখা')}</th>
                <th style={{ width: '110px' }}>{L('Code *', 'কোড *')}</th>
                <th style={{ minWidth: '180px' }}>{L('English name *', 'ইংরেজি নাম *')}</th>
                <th style={{ minWidth: '160px' }}>{L('Bangla name', 'বাংলা নাম')}</th>
                <th style={{ minWidth: '210px' }}>{L('Address', 'ঠিকানা')}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <select
                    className="ql-sheet-select"
                    aria-label={L('Branch', 'শাখা')}
                    value={form.branchId}
                    onChange={(event) => setForm({ ...form, branchId: event.target.value })}
                  >
                    <option value="">{L('Unmapped (optional)', 'শাখা ছাড়া (ঐচ্ছিক)')}</option>
                    {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.code} · {branch.nameEn}</option>)}
                  </select>
                </td>
                <td>
                  <input
                    className="ql-sheet-input ql-num"
                    aria-label={L('Code', 'কোড')}
                    value={form.code}
                    onChange={(event) => setForm({ ...form, code: event.target.value })}
                    maxLength={32}
                    placeholder="WH-01"
                  />
                </td>
                <td>
                  <input
                    className="ql-sheet-input"
                    aria-label={L('English name', 'ইংরেজি নাম')}
                    value={form.nameEn}
                    onChange={(event) => setForm({ ...form, nameEn: event.target.value })}
                    maxLength={200}
                    placeholder={L('Central Store', 'কেন্দ্রীয় গুদাম')}
                  />
                </td>
                <td>
                  <input
                    className="ql-sheet-input"
                    aria-label={L('Bangla name', 'বাংলা নাম')}
                    value={form.nameBn}
                    onChange={(event) => setForm({ ...form, nameBn: event.target.value })}
                    maxLength={200}
                  />
                </td>
                <td>
                  <input
                    className="ql-sheet-input"
                    aria-label={L('Address', 'ঠিকানা')}
                    value={form.address}
                    onChange={(event) => setForm({ ...form, address: event.target.value })}
                    maxLength={500}
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </SpreadsheetGrid>
      ) : null}
      <DataTableContainer
        header={
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-[13px] font-medium text-ql-ink"><input type="checkbox" checked={includeInactive} onChange={(event) => setIncludeInactive(event.target.checked)} />{L('Include inactive', 'নিষ্ক্রিয় সহ')}</label>
            <button type="button" onClick={() => void load()} className="ql-btn ql-btn-secondary min-h-10 text-[13px]"><RefreshCw size={14} className={loading ? 'animate-spin' : ''} />{L('Refresh', 'রিফ্রেশ')}</button>
          </div>
        }
      >
        <table className="ql-table w-full min-w-[760px] text-left text-[13px]">
          <caption className="sr-only">{L('Warehouses register', 'গুদাম নিবন্ধন')}</caption>
          <thead>
            <tr>
              <th scope="col">{L('Code', 'কোড')}</th>
              <th scope="col">{L('Name', 'নাম')}</th>
              <th scope="col">{L('Branch', 'শাখা')}</th>
              <th scope="col">{L('Status', 'অবস্থা')}</th>
              <th scope="col" className="text-right">{L('Actions', 'কার্যক্রম')}</th>
            </tr>
          </thead>
          <tbody>
            {loading && warehouses.length === 0 ? (
              Array.from({ length: 3 }).map((_, idx) => (
                <tr key={`skeleton-${idx}`}>
                  <td colSpan={5} className="py-3">
                    <div className="ql-skeleton h-5 w-full" />
                  </td>
                </tr>
              ))
            ) : warehouses.length === 0 ? (
              <tr><td colSpan={5} className="px-3 py-8 text-center text-[13px] text-ql-ink-muted">{L('No warehouses found.', 'কোনো গুদাম পাওয়া যায়নি।')}</td></tr>
            ) : warehouses.map((warehouse) => (
              <tr key={warehouse.id}>
                <td className="ql-num text-[12px] text-ql-ink">{warehouse.code}</td>
                <td><p className="font-semibold text-ql-ink">{warehouse.nameEn}</p>{warehouse.nameBn ? <p className="text-[12px] text-ql-ink-muted">{warehouse.nameBn}</p> : null}</td>
                <td>{warehouse.branchCode ? `${warehouse.branchCode} · ${warehouse.branchName}` : '—'}</td>
                <td><span className={warehouse.status === 'ACTIVE' ? 'ql-badge ql-badge-success' : 'ql-badge ql-badge-neutral'}>{humanizeEnumLabel(warehouse.status, locale)}</span></td>
                <td>
                  <div className="flex justify-end gap-1.5">
                    {canManage ? <button type="button" onClick={() => { setEditingId(warehouse.id); setForm({ branchId: warehouse.branchId ?? '', code: warehouse.code, nameEn: warehouse.nameEn, nameBn: warehouse.nameBn ?? '', address: warehouse.address ?? '' }); setFormOpen(true); }} className="ql-btn ql-btn-secondary ql-btn-sm"><Pencil size={12} />{L('Edit', 'সম্পাদনা')}</button> : null}
                    {canManage ? <button type="button" onClick={() => changeStatus(warehouse)} className="ql-btn ql-btn-secondary ql-btn-sm">{warehouse.status === 'ACTIVE' ? L('Deactivate', 'নিষ্ক্রিয়') : L('Reactivate', 'সক্রিয়')}</button> : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTableContainer>

      <ConfirmDialog
        open={statusTarget !== null}
        onCancel={() => {
          setStatusTarget(null);
          setStatusReason('');
          setStatusReasonError(null);
        }}
        onConfirm={() => void executeStatusChange()}
        locale={locale}
        loading={confirmLoading}
        confirmDisabled={statusReason.trim().length < 3}
        tone={statusTarget?.status === 'ACTIVE' ? 'danger' : 'brand'}
        title={
          statusTarget?.status === 'ACTIVE'
            ? L('Deactivate warehouse?', 'গুদাম নিষ্ক্রিয় করবেন?')
            : L('Reactivate warehouse?', 'গুদাম পুনরায় সক্রিয় করবেন?')
        }
        description={
          statusTarget
            ? statusTarget.status === 'ACTIVE'
              ? L(`Deactivate ${statusTarget.code}? Warehouses holding stock must be emptied first.`, `${statusTarget.code} নিষ্ক্রিয় করবেন? স্টক থাকা গুদাম আগে খালি করতে হবে।`)
              : L(`Reactivate ${statusTarget.code}?`, `${statusTarget.code} পুনরায় সক্রিয় করবেন?`)
            : undefined
        }
        confirmLabel={statusTarget?.status === 'ACTIVE' ? L('Deactivate', 'নিষ্ক্রিয়') : L('Reactivate', 'সক্রিয়')}
      >
        <Field label={L('Reason (3–500 characters)', 'কারণ (৩–৫০০ অক্ষর)')} required>
          <textarea
            rows={2}
            value={statusReason}
            onChange={(event) => {
              setStatusReason(event.target.value);
              if (statusReasonError) setStatusReasonError(null);
            }}
            className={INPUT_CLASS}
            maxLength={500}
            placeholder={L('State why this warehouse status is changing…', 'কেন এই গুদামের অবস্থা পরিবর্তন হচ্ছে লিখুন…')}
          />
          {statusReasonError ? (
            <p role="alert" className="mt-1 text-[12px] font-medium text-ql-danger">{statusReasonError}</p>
          ) : null}
        </Field>
      </ConfirmDialog>
    </div>
  );
}
