import { useEffect, useState, type FormEvent } from 'react';
import { apiRequest } from '../auth/api';
import { PERMISSION_LABELS, ROLE_LABELS } from '../auth/roles';
import type { AuthCompany, ServerPermission, ServerRole, TeamMember } from '../auth/types';
import { localized, type Locale } from '../core/i18n';

interface Dimension {
  id: string;
  code: string;
  name: string;
}
interface Role {
  id: string;
  name: string;
  preset: ServerRole;
  allowedBranchIds: string[] | null;
  allowedCostCenterIds: string[] | null;
  maxApprovalAmountMinor: string | null;
  overrides: Array<{ permission: ServerPermission; granted: boolean }>;
}
interface Catalog {
  roles: Role[];
  presets: Array<{ preset: ServerRole; permissions: ServerPermission[] }>;
  permissions: ServerPermission[];
  branches: Dimension[];
  costCenters: Dimension[];
  assignments: Array<{ userId: string; roleId: string }>;
}

export function CompanyRoleBuilder({
  company,
  members,
  onAssigned,
  locale,
}: {
  company: AuthCompany;
  members: TeamMember[];
  onAssigned: () => Promise<void>;
  locale: Locale;
}) {
  const L = (en: string, bn: string) => localized(locale, en, bn);
  const path = '/companies/' + company.id + '/roles';
  const [open, setOpen] = useState(false);
  const [catalog, setCatalog] = useState<Catalog>();
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [preset, setPreset] = useState<ServerRole>('ACCOUNTANT');
  const [userId, setUserId] = useState('');
  const [roleId, setRoleId] = useState('');
  useEffect(() => {
    if (!open) return;
    let stale = false;
    setError('');
    setCatalog(undefined);
    setUserId('');
    setRoleId('');
    void apiRequest<Catalog>(path)
      .then((data) => {
        if (!stale) setCatalog(data);
      })
      .catch((err: Error) => {
        if (!stale) setError(err.message);
      });
    return () => {
      stale = true;
    };
  }, [path, open, members]);
  const eligible = members.filter(
    (member) =>
      member.status === 'ACTIVE' &&
      !['OWNER', 'ADMIN'].includes(member.role) &&
      member.companyScope.some(
        (grant) =>
          grant.companyId === company.id && grant.status === 'ACTIVE' && !['OWNER', 'ADMIN'].includes(grant.role),
      ),
  );
  const current = (id: string) => catalog?.assignments.find((a) => a.userId === id)?.roleId ?? '';
  const base = catalog?.presets.find((p) => p.preset === preset)?.permissions ?? [];
  const selected = catalog?.roles.find((role) => role.id === roleId);
  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!catalog || busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const overrides = catalog.permissions
      .map((permission) => ({ permission, granted: data.has(permission) }))
      .filter((item) => item.granted !== base.includes(item.permission));
    const scope = (key: string) => (data.has(key) ? data.getAll(key) : null);
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (data.has('EXPORT_PAYROLL_BANK_FILES') && !data.has('VIEW_PAYROLL_PII'))
        throw new Error(
          L(
            'Bank exports require payroll PII access.',
            'ব্যাংক রপ্তানির জন্য পে-রোল ব্যক্তিগত তথ্য দেখার অনুমতি প্রয়োজন।',
          ),
        );
      const { role } = await apiRequest<{ role: Role }>(path, {
        method: 'POST',
        body: {
          name: data.get('name'),
          preset,
          overrides,
          allowedBranchIds: scope('branches'),
          allowedCostCenterIds: scope('centers'),
          maxApprovalAmountMinor: data.get('limit') || null,
        },
      });
      setCatalog({ ...catalog, roles: [...catalog.roles, role] });
      form.reset();
      setPreset('ACCOUNTANT');
      setNotice(L('Role created. Select a member to assign it.', 'ভূমিকা তৈরি হয়েছে। একজন সদস্য নির্বাচন করুন।'));
    } catch (err) {
      if (err instanceof Error) setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const assign = async (event: FormEvent) => {
    event.preventDefault();
    if (!catalog || !userId || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiRequest(path + '/members/' + userId, { method: 'PATCH', body: { roleId: roleId || null } });
      setCatalog({
        ...catalog,
        assignments: [...catalog.assignments.filter((a) => a.userId !== userId), { userId, roleId }],
      });
      await onAssigned();
      setNotice(
        L(
          'Access updated. The member must sign in again.',
          'প্রবেশাধিকার আপডেট হয়েছে। সদস্যকে আবার সাইন ইন করতে হবে।',
        ),
      );
    } catch (err) {
      if (err instanceof Error) setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const dimensions = (label: string, name: string, items: Dimension[]) => (
    <fieldset className="min-w-0">
      <legend className="ql-label">{label}</legend>
      <div className="mt-2 max-h-36 space-y-2 overflow-auto">
        {items.map((item) => (
          <label key={item.id} className="flex items-center gap-2">
            <input type="checkbox" name={name} value={item.id} />
            {item.code} · {item.name}
          </label>
        ))}
        {!items.length && L('None configured', 'কোনোটি সেট করা হয়নি')}
      </div>
    </fieldset>
  );
  const field = 'ql-select min-h-11 w-full';
  return (
    <details className="ql-card p-5 text-sm" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer text-[16px] font-semibold text-ql-ink">
        {L('Custom roles', 'কাস্টম ভূমিকা')} · {company.legalName}
      </summary>
      {error && (
        <p role="alert" className="ql-alert ql-alert-danger mt-4">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="ql-alert ql-alert-success mt-4">
          {notice}
        </p>
      )}
      {open && !catalog && !error && <p role="status">{L('Loading roles…', 'ভূমিকা লোড হচ্ছে…')}</p>}
      {open && catalog && (
        <>
          <form onSubmit={assign} className="mt-5 space-y-3">
            <div className="grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
              <label className="ql-label">
                {L('Company member', 'কোম্পানির সদস্য')}
                <select
                  className={field}
                  value={userId}
                  disabled={busy}
                  onChange={(e) => {
                    setUserId(e.target.value);
                    setRoleId(current(e.target.value));
                    setNotice('');
                  }}
                >
                  <option value="">{L('Select a member', 'সদস্য নির্বাচন করুন')}</option>
                  {eligible.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name} · {m.email}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ql-label">
                {L('Company role', 'কোম্পানির ভূমিকা')}
                <select
                  className={field}
                  value={roleId}
                  disabled={busy || !userId}
                  onChange={(e) => setRoleId(e.target.value)}
                >
                  <option value="">{L('Use existing system role', 'বিদ্যমান সিস্টেম ভূমিকা ব্যবহার করুন')}</option>
                  {catalog.roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="ql-btn ql-btn-primary min-h-11"
                disabled={busy || !userId || current(userId) === roleId}
              >
                {L('Apply role', 'ভূমিকা প্রয়োগ করুন')}
              </button>
            </div>
            {selected && (
              <p>
                {L(ROLE_LABELS[selected.preset].label_en, ROLE_LABELS[selected.preset].label_bn)} ·{' '}
                {selected.overrides
                  .map(
                    (o) =>
                      (o.granted ? '+ ' : '− ') +
                      L(PERMISSION_LABELS[o.permission].en, PERMISSION_LABELS[o.permission].bn),
                  )
                  .join(', ')}
                {(
                  [
                    ['branches', selected.allowedBranchIds],
                    ['costCenters', selected.allowedCostCenterIds],
                  ] as const
                ).map(
                  ([key, ids]) =>
                    ids && (
                      <span key={key}>
                        {' '}
                        · {ids.map((id) => catalog[key].find((d) => d.id === id)?.name ?? id).join(', ')}
                      </span>
                    ),
                )}
                {selected.maxApprovalAmountMinor && (
                  <>
                    {' '}
                    · {L('Approval limit (poisha)', 'অনুমোদন সীমা (পয়সা)')} {selected.maxApprovalAmountMinor}
                  </>
                )}
              </p>
            )}
            <p>
              {L(
                'Only active company grants are eligible. Applying a role signs the member out.',
                'শুধু সক্রিয় কোম্পানি সদস্যদের ভূমিকা দেওয়া যায়। পরিবর্তনে সদস্য সাইন আউট হবেন।',
              )}
            </p>
          </form>
          <form onSubmit={save} className="mt-6 space-y-4 border-t pt-5">
            <h3 className="font-semibold">{L('Create a role', 'ভূমিকা তৈরি করুন')}</h3>
            <fieldset disabled={busy} className="space-y-4">
              <div className="grid gap-4 md:grid-cols-3">
                <label className="ql-label">
                  {L('Role name', 'ভূমিকার নাম')}
                  <input className="ql-input min-h-11 w-full" name="name" required maxLength={80} pattern=".*\S.*" />
                </label>
                <label className="ql-label">
                  {L('Start from', 'মূল ভূমিকা')}
                  <select className={field} value={preset} onChange={(e) => setPreset(e.target.value as ServerRole)}>
                    {catalog.presets.map(({ preset: p }) => (
                      <option key={p} value={p}>
                        {L(ROLE_LABELS[p].label_en, ROLE_LABELS[p].label_bn)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="ql-label">
                  {L('Approval limit (poisha)', 'অনুমোদন সীমা (পয়সা)')}
                  <input
                    className="ql-input min-h-11 w-full"
                    name="limit"
                    inputMode="numeric"
                    pattern="0|[1-9][0-9]*"
                    maxLength={19}
                    placeholder={L('No limit', 'সীমা নেই')}
                  />
                </label>
              </div>
              <fieldset key={preset}>
                <legend className="ql-label">{L('Permissions', 'অনুমতি')}</legend>
                <div className="mt-2 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {catalog.permissions.map((p) => (
                    <label className="flex items-center gap-2" key={p}>
                      <input type="checkbox" name={p} defaultChecked={base.includes(p)} />
                      {L(PERMISSION_LABELS[p].en, PERMISSION_LABELS[p].bn)}
                    </label>
                  ))}
                </div>
              </fieldset>
              <p>
                {L(
                  'Leave a list empty for unrestricted access. Selecting dimensions blocks operations that cannot enforce them.',
                  'সীমা না দিতে তালিকা খালি রাখুন। নির্বাচিত সীমা প্রয়োগ করা যায় না এমন কাজ বন্ধ থাকবে।',
                )}
              </p>
              <div className="grid gap-4 md:grid-cols-2">
                {dimensions(L('Allowed branches', 'অনুমোদিত শাখা'), 'branches', catalog.branches)}
                {dimensions(L('Allowed cost centers', 'অনুমোদিত ব্যয় কেন্দ্র'), 'centers', catalog.costCenters)}
              </div>
              <button className="ql-btn ql-btn-secondary min-h-11">{L('Create role', 'ভূমিকা তৈরি করুন')}</button>
            </fieldset>
          </form>
        </>
      )}
    </details>
  );
}
