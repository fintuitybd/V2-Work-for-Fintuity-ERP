import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { Check, Loader2, MailPlus, Plus, RefreshCw, ShieldCheck, Trash2, X } from 'lucide-react';
import { ApiError, authApi } from '../auth/api';
import { useAuth } from '../auth/AuthContext';
import { ROLE_LABELS, ROLE_TONE, SERVER_ROLES } from '../auth/roles';
import type { ServerRole, TeamInvitation, TeamMember } from '../auth/types';
import { ConfirmDialog } from '../components/ui/ConfirmDialog';
import { DataTableContainer } from '../components/ui/DataTable';
import { localized, type Locale } from '../core/i18n';
import { humanizeEnumLabel } from '../components/ui/WorkstationVisuals';
import { usePreferences } from '../preferences/AppPreferences';
import { PageHeader } from '../shell/PageHeader';

type PendingAction =
  | { kind: 'role'; member: TeamMember; nextRole: ServerRole }
  | { kind: 'remove'; member: TeamMember }
  | { kind: 'revoke-company'; member: TeamMember; companyId: string; companyName: string }
  | { kind: 'revoke'; invitation: TeamInvitation }
  | null;

function formatInstant(value: string, locale: Locale): string {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' });
}

function teamStatusLabel(status: string, locale: Locale): string {
  const map: Record<string, [string, string]> = {
    ACTIVE: ['Active', 'সক্রিয়'],
    REMOVED: ['Removed', 'অপসারিত'],
    SUSPENDED: ['Suspended', 'স্থগিত'],
    PENDING: ['Pending', 'অপেক্ষমাণ'],
    ACCEPTED: ['Accepted', 'গৃহীত'],
    EXPIRED: ['Expired', 'মেয়াদোত্তীর্ণ'],
    REVOKED: ['Revoked', 'প্রত্যাহৃত'],
  };
  const hit = map[status];
  return hit ? localized(locale, hit[0], hit[1]) : humanizeEnumLabel(status, locale);
}

export default function TeamAccessPage({ initialMembers }: { initialMembers?: TeamMember[] } = {}) {
  const auth = useAuth();
  const { locale } = usePreferences();
  const inviteEmailId = useId();
  const inviteRoleId = useId();
  const L = useCallback((en: string, bn: string): string => localized(locale, en, bn), [locale]);
  const [members, setMembers] = useState<TeamMember[]>(initialMembers ?? []);
  const [invitations, setInvitations] = useState<TeamInvitation[]>([]);
  const [draftRoles, setDraftRoles] = useState<Record<string, ServerRole>>({});
  const [grantDrafts, setGrantDrafts] = useState<Record<string, { companyId: string; roleOverride: ServerRole | '' }>>(
    {},
  );
  const [loading, setLoading] = useState(!initialMembers);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ServerRole>('ACCOUNTANT');
  const [selectedCompanies, setSelectedCompanies] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);

  const canManage = auth.hasOrganisationPermission('MANAGE_USERS_AND_ORG');
  const organisationId = auth.activeMembership?.organisationId;
  const orgCompanies = useMemo(
    () => auth.companies.filter((company) => company.organisationId === organisationId),
    [auth.companies, organisationId],
  );
  const assignableRoles = useMemo(
    () => SERVER_ROLES.filter((entry) => entry !== 'OWNER' || auth.activeMembership?.role === 'OWNER'),
    [auth.activeMembership?.role],
  );

  const load = useCallback(async (): Promise<void> => {
    if (!organisationId || !canManage) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [memberResponse, invitationResponse] = await Promise.all([
        authApi.members(organisationId),
        authApi.invitations(organisationId),
      ]);
      setMembers(memberResponse.members);
      setInvitations(invitationResponse.invitations);
      setDraftRoles({});
      setGrantDrafts({});
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : L('Team data could not be loaded.', 'টিমের তথ্য লোড করা যায়নি।'));
    } finally {
      setLoading(false);
    }
  }, [organisationId, canManage, L]);

  useEffect(() => {
    if (initialMembers) return;
    void load();
  }, [initialMembers, load]);

  const grantCompany = async (member: TeamMember, companyId: string, roleOverride: ServerRole | ''): Promise<void> => {
    if (!organisationId || !companyId) return;
    setBusyId(member.userId);
    setError(null);
    setNotice(null);
    try {
      await authApi.grantCompanyAccess(
        organisationId,
        member.userId,
        companyId,
        roleOverride ? { roleOverride } : {},
      );
      setNotice(
        L(
          `Client access granted to ${member.name}.`,
          `${member.name}-কে ক্লায়েন্ট প্রবেশাধিকার দেওয়া হয়েছে।`,
        ),
      );
      await load();
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught.message
          : L('Client access could not be granted.', 'ক্লায়েন্ট প্রবেশাধিকার দেওয়া যায়নি।'),
      );
    } finally {
      setBusyId(null);
    }
  };

  const toggleCompany = (companyId: string): void => {
    setSelectedCompanies((current) =>
      current.includes(companyId) ? current.filter((id) => id !== companyId) : [...current, companyId],
    );
  };

  const invite = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!organisationId) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const result = await authApi.createInvitation(organisationId, {
        email: email.trim(),
        role,
        companyIds: selectedCompanies,
      });
      setNotice(result.message);
      setEmail('');
      setSelectedCompanies([]);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : L('The invitation could not be created.', 'আমন্ত্রণ তৈরি করা যায়নি।'));
    } finally {
      setSaving(false);
    }
  };

  const resend = async (invitation: TeamInvitation): Promise<void> => {
    if (!organisationId) return;
    setBusyId(invitation.id);
    setError(null);
    try {
      const result = await authApi.resendInvitation(organisationId, invitation.id);
      setNotice(result.message);
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : L('The invitation could not be resent.', 'আমন্ত্রণ আবার পাঠানো যায়নি।'));
    } finally {
      setBusyId(null);
    }
  };

  const confirmPending = async (): Promise<void> => {
    if (!organisationId || !pendingAction) return;
    setError(null);
    if (pendingAction.kind === 'role') {
      const { member, nextRole } = pendingAction;
      setBusyId(member.userId);
      try {
        await authApi.updateMember(organisationId, member.userId, { role: nextRole });
        setPendingAction(null);
        setNotice(L('Member role updated. Their sessions were revoked.', 'সদস্যের ভূমিকা আপডেট হয়েছে। তাদের সেশন বাতিল হয়েছে।'));
        await load();
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : L('The role could not be changed.', 'ভূমিকা পরিবর্তন করা যায়নি।'));
        setPendingAction(null);
      } finally {
        setBusyId(null);
      }
      return;
    }

    if (pendingAction.kind === 'remove') {
      const { member } = pendingAction;
      setBusyId(member.userId);
      try {
        await authApi.updateMember(organisationId, member.userId, { status: 'REMOVED' });
        setPendingAction(null);
        setNotice(L('Member removed and sessions revoked.', 'সদস্য সরানো হয়েছে এবং সেশন বাতিল হয়েছে।'));
        await load();
      } catch (caught) {
        setError(caught instanceof ApiError ? caught.message : L('The member could not be removed.', 'সদস্য সরানো যায়নি।'));
        setPendingAction(null);
      } finally {
        setBusyId(null);
      }
      return;
    }

    if (pendingAction.kind === 'revoke-company') {
      const { member, companyId, companyName } = pendingAction;
      setBusyId(member.userId);
      try {
        const result = await authApi.revokeCompanyAccess(organisationId, member.userId, companyId);
        setPendingAction(null);
        setNotice(
          result.remainingActiveGrants > 0
            ? L(
                `Revoked ${member.name}'s access to ${companyName}. Remaining client assignments stay active.`,
                `${companyName}-এ ${member.name}-এর প্রবেশাধিকার প্রত্যাহার হয়েছে। বাকি ক্লায়েন্ট বরাদ্দ সক্রিয় আছে।`,
              )
            : L(
                `Revoked ${member.name}'s final client assignment (${companyName}). Active sessions were signed out.`,
                `${member.name}-এর শেষ ক্লায়েন্ট বরাদ্দ (${companyName}) প্রত্যাহার হয়েছে। চলমান সেশন সাইন আউট হয়েছে।`,
              ),
        );
        await load();
      } catch (caught) {
        setError(
          caught instanceof ApiError
            ? caught.message
            : L('Client access could not be revoked.', 'ক্লায়েন্ট প্রবেশাধিকার প্রত্যাহার করা যায়নি।'),
        );
        setPendingAction(null);
      } finally {
        setBusyId(null);
      }
      return;
    }

    const { invitation } = pendingAction;
    setBusyId(invitation.id);
    try {
      await authApi.revokeInvitation(organisationId, invitation.id);
      setPendingAction(null);
      setNotice(L('Invitation revoked.', 'আমন্ত্রণ প্রত্যাহার হয়েছে।'));
      await load();
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : L('The invitation could not be revoked.', 'আমন্ত্রণ প্রত্যাহার করা যায়নি।'));
      setPendingAction(null);
    } finally {
      setBusyId(null);
    }
  };

  if (auth.demoMode && !initialMembers) {
    return (
      <div className="space-y-4">
        <PageHeader
          title={L('Team & access', 'টিম ও প্রবেশাধিকার')}
          description={L(
            'Team invitations and member changes require a signed-in live workspace. In Preview Workspace mode, user lists stay fixed so you can safely explore.',
            'টিম আমন্ত্রণ ও সদস্য পরিবর্তনের জন্য সাইন-ইন করা লাইভ ওয়ার্কস্পেস প্রয়োজন। প্রিভিউ ওয়ার্কস্পেস মোডে ব্যবহারকারীর তালিকা স্থির থাকে যাতে আপনি নিরাপদে দেখতে পারেন।',
          )}
        />
      </div>
    );
  }

  if (!canManage) {
    return (
      <div className="space-y-4">
        <PageHeader
          title={L('Team & access', 'টিম ও প্রবেশাধিকার')}
          description={L(
            'Your role cannot manage users or invitations. Ask an owner or administrator.',
            'আপনার ভূমিকা ব্যবহারকারী বা আমন্ত্রণ পরিচালনা করতে পারে না। মালিক বা প্রশাসকের কাছে জিজ্ঞাসা করুন।',
          )}
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={L('Access Governance', 'প্রবেশাধিকার ও নিরাপত্তা')}
        title={L('Team & access', 'টিম ও প্রবেশাধিকার')}
        description={L(
          'Invite teammates to this organisation, assign a role, and limit access to specific companies.',
          'এই প্রতিষ্ঠানে সহকর্মীদের আমন্ত্রণ করুন, ভূমিকা দিন এবং নির্দিষ্ট কোম্পানিতে প্রবেশাধিকার সীমাবদ্ধ করুন।',
        )}
        actions={
          <span className="ql-badge ql-badge-neutral">
            <ShieldCheck size={12} aria-hidden="true" /> {L('Role-based permissions', 'ভূমিকাভিত্তিক অনুমতি')}
          </span>
        }
      />

      {error ? (
        <div role="alert" className="ql-alert ql-alert-danger">
          <span>{error}</span>
        </div>
      ) : null}
      {notice ? (
        <div role="status" className="ql-alert ql-alert-success">
          <span>{notice}</span>
        </div>
      ) : null}

      <section className="ql-card p-5 sm:p-6">
        <h2 className="text-[16px] font-semibold text-ql-ink">{L('Invite teammate', 'সহকর্মী আমন্ত্রণ')}</h2>
        <form onSubmit={invite} className="mt-4 grid gap-4 lg:grid-cols-[1.2fr_0.8fr_1.6fr_auto] lg:items-end">
          <div className="block">
            <label htmlFor={inviteEmailId} className="ql-label">{L('Email address', 'ইমেইল ঠিকানা')}</label>
            <input
              id={inviteEmailId}
              className="ql-input min-h-11 w-full text-[14px]"
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="name@company.com"
              disabled={saving}
            />
          </div>
          <div className="block">
            <label htmlFor={inviteRoleId} className="ql-label">{L('Role', 'ভূমিকা')}</label>
            <select
              id={inviteRoleId}
              className="ql-select min-h-11 w-full text-[14px]"
              value={role}
              onChange={(event) => setRole(event.target.value as ServerRole)}
              disabled={saving}
            >
              {SERVER_ROLES.filter((entry) => entry !== 'OWNER' || auth.activeMembership?.role === 'OWNER').map((entry) => (
                <option key={entry} value={entry}>
                  {L(ROLE_LABELS[entry].label_en, ROLE_LABELS[entry].label_bn)} — {L(ROLE_LABELS[entry].note_en, ROLE_LABELS[entry].note_bn)}
                </option>
              ))}
            </select>
          </div>
          <fieldset>
            <legend className="ql-label">{L('Company scope', 'কোম্পানির পরিধি')}</legend>
            <div className="flex flex-wrap gap-1.5">
              {orgCompanies.map((company) => (
                <label
                  key={company.id}
                  className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-ql-control border border-ql-border-strong bg-ql-surface px-2.5 text-[13px] text-ql-ink"
                >
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-ql-border-strong accent-ql-brand"
                    checked={selectedCompanies.includes(company.id)}
                    onChange={() => toggleCompany(company.id)}
                    disabled={saving}
                  />
                  {company.legalName}
                </label>
              ))}
              {orgCompanies.length === 0 ? (
                <span className="text-[13px] text-ql-ink-muted">{L('No company assigned yet.', 'এখনও কোনো কোম্পানি নির্ধারিত নেই।')}</span>
              ) : null}
            </div>
            <p className="mt-1 text-[12px] text-ql-ink-subtle">
              {L('Owner and Admin invitations may be organisation-wide. Other roles need at least one company.', 'মালিক ও প্রশাসক আমন্ত্রণ প্রতিষ্ঠান-ব্যাপী হতে পারে। অন্য ভূমিকার জন্য অন্তত একটি কোম্পানি প্রয়োজন।')}
            </p>
          </fieldset>
          <button type="submit" disabled={saving} className="ql-btn ql-btn-primary min-h-11 justify-center text-[14px]">
            {saving ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <MailPlus size={16} aria-hidden="true" />}
            {L('Send invitation', 'আমন্ত্রণ পাঠান')}
          </button>
        </form>
      </section>

      <DataTableContainer
        className="shadow-card"
        header={
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-semibold text-ql-ink">{L('Members', 'সদস্য')}</h2>
              <p className="mt-0.5 text-[13px] text-ql-ink-muted">
                {L('Select a new role and choose Apply to confirm. Updating a role revokes the member’s active sessions.', 'নতুন ভূমিকা নির্বাচন করে প্রয়োগ করুন। ভূমিকা আপডেটে সদস্যের চলমান সেশন বাতিল হয়।')}
              </p>
            </div>
            <button type="button" onClick={() => void load()} disabled={loading} className="ql-btn ql-btn-secondary min-h-10 text-[13px]">
              {loading ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={14} aria-hidden="true" />} {L('Refresh', 'রিফ্রেশ')}
            </button>
          </div>
        }
      >
        {loading ? (
          <div className="space-y-3 p-4" role="status" aria-label={L('Loading members', 'সদস্য লোড হচ্ছে')}>
            <div className="ql-skeleton h-10 w-full" />
            <div className="ql-skeleton h-10 w-full" />
            <div className="ql-skeleton h-10 w-full" />
          </div>
        ) : members.length === 0 ? (
          <p className="px-4 py-6 text-[14px] text-ql-ink-muted">{L('No members found.', 'কোনো সদস্য পাওয়া যায়নি।')}</p>
        ) : (
          <table className="ql-table w-full min-w-[760px]">
            <caption className="sr-only">{L('Organisation team members', 'প্রতিষ্ঠানের টিম সদস্য')}</caption>
            <thead>
              <tr>
                <th scope="col">{L('Member', 'সদস্য')}</th>
                <th scope="col">{L('Role', 'ভূমিকা')}</th>
                <th scope="col">{L('Company scope', 'কোম্পানির পরিধি')}</th>
                <th scope="col">{L('Last sign-in', 'শেষ সাইন ইন')}</th>
                <th scope="col">{L('Actions', 'কার্যক্রম')}</th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => {
                const isSelf = member.userId === auth.user?.id;
                const selectedRole = draftRoles[member.userId] ?? member.role;
                const roleDirty = selectedRole !== member.role;
                return (
                  <tr key={member.userId} className="align-top">
                    <td>
                      <p className="font-semibold text-ql-ink">{member.name}</p>
                      <p className="text-[12px] text-ql-ink-muted">{member.email}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span className={`ql-badge ${ROLE_TONE[member.role]}`}>
                          {L(ROLE_LABELS[member.role].label_en, ROLE_LABELS[member.role].label_bn)}
                        </span>
                        {member.status !== 'ACTIVE' ? (
                          <span className="ql-badge ql-badge-warn">{teamStatusLabel(member.status, locale)}</span>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          className="ql-select min-h-10 w-auto min-w-[160px] text-[13px]"
                          value={selectedRole}
                          onChange={(event) =>
                            setDraftRoles((current) => ({
                              ...current,
                              [member.userId]: event.target.value as ServerRole,
                            }))
                          }
                          disabled={busyId === member.userId || isSelf}
                          aria-label={L(`Role for ${member.name}`, `${member.name}-এর ভূমিকা`)}
                        >
                          {SERVER_ROLES.map((entry) => (
                            <option key={entry} value={entry}>
                              {L(ROLE_LABELS[entry].label_en, ROLE_LABELS[entry].label_bn)}
                            </option>
                          ))}
                        </select>
                        {roleDirty && !isSelf ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPendingAction({ kind: 'role', member, nextRole: selectedRole })}
                              disabled={busyId === member.userId}
                              className="ql-btn ql-btn-primary min-h-9 px-3 text-[12px]"
                            >
                              <Check size={13} aria-hidden="true" />
                              {L('Apply', 'প্রয়োগ')}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDraftRoles((current) => {
                                  const next = { ...current };
                                  delete next[member.userId];
                                  return next;
                                })
                              }
                              disabled={busyId === member.userId}
                              className="ql-btn ql-btn-secondary min-h-9 px-2.5 text-[12px]"
                            >
                              {L('Reset', 'বাতিল')}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </td>
                    <td className="min-w-[260px] text-ql-ink-muted">
                      {(() => {
                        const grantableCompanies = orgCompanies.filter(
                          (company) => !member.companyScope.some((scope) => scope.companyId === company.id),
                        );
                        const draft = grantDrafts[member.userId] ?? {
                          companyId: grantableCompanies[0]?.id ?? '',
                          roleOverride: '' as ServerRole | '',
                        };
                        const activeGrantCompanyId = grantableCompanies.some((c) => c.id === draft.companyId)
                          ? draft.companyId
                          : (grantableCompanies[0]?.id ?? '');
                        return (
                          <div className="space-y-2">
                            {member.companyScope.length > 0 ? (
                              <ul className="flex flex-wrap gap-1.5">
                                {member.companyScope.map((company) => (
                                  <li
                                    key={company.companyId}
                                    className="inline-flex items-center gap-1.5 rounded-ql-control border border-ql-border bg-ql-surface-muted px-2 py-1 text-[12px] text-ql-ink"
                                  >
                                    <span className="font-medium">{company.legalName}</span>
                                    <span className={`ql-badge ${ROLE_TONE[company.role]}`}>
                                      {L(ROLE_LABELS[company.role].label_en, ROLE_LABELS[company.role].label_bn)}
                                    </span>
                                    {!isSelf ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setPendingAction({
                                            kind: 'revoke-company',
                                            member,
                                            companyId: company.companyId,
                                            companyName: company.legalName,
                                          })
                                        }
                                        disabled={busyId === member.userId}
                                        aria-label={L(
                                          `Revoke ${member.name}'s access to ${company.legalName}`,
                                          `${company.legalName}-এ ${member.name}-এর প্রবেশাধিকার প্রত্যাহার করুন`,
                                        )}
                                        className="inline-flex min-h-8 min-w-8 items-center justify-center rounded-ql-control text-ql-danger transition hover:bg-ql-danger-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus disabled:opacity-50"
                                      >
                                        <X size={13} aria-hidden="true" />
                                      </button>
                                    ) : null}
                                  </li>
                                ))}
                              </ul>
                            ) : (
                              <p className="text-[13px] text-ql-ink-muted">
                                {member.explicitScope
                                  ? L('No company access', 'কোনো কোম্পানির প্রবেশাধিকার নেই')
                                  : member.role === 'OWNER' || member.role === 'ADMIN'
                                    ? L('All organisation companies', 'প্রতিষ্ঠানের সব কোম্পানি')
                                    : L('No company access', 'কোনো কোম্পানির প্রবেশাধিকার নেই')}
                              </p>
                            )}
                            {!isSelf && grantableCompanies.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                <select
                                  className="ql-select min-h-9 w-auto max-w-[190px] text-[12px]"
                                  value={activeGrantCompanyId}
                                  onChange={(event) =>
                                    setGrantDrafts((current) => ({
                                      ...current,
                                      [member.userId]: {
                                        companyId: event.target.value,
                                        roleOverride: draft.roleOverride,
                                      },
                                    }))
                                  }
                                  disabled={busyId === member.userId}
                                  aria-label={L(
                                    `Select client to grant to ${member.name}`,
                                    `${member.name}-এর জন্য ক্লায়েন্ট নির্বাচন করুন`,
                                  )}
                                >
                                  {grantableCompanies.map((company) => (
                                    <option key={company.id} value={company.id}>
                                      {company.legalName}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  className="ql-select min-h-9 w-auto max-w-[165px] text-[12px]"
                                  value={draft.roleOverride}
                                  onChange={(event) =>
                                    setGrantDrafts((current) => ({
                                      ...current,
                                      [member.userId]: {
                                        companyId: activeGrantCompanyId,
                                        roleOverride: event.target.value as ServerRole | '',
                                      },
                                    }))
                                  }
                                  disabled={busyId === member.userId}
                                  aria-label={L(
                                    `Client role override for ${member.name}`,
                                    `${member.name}-এর ক্লায়েন্ট ভূমিকা`,
                                  )}
                                >
                                  <option value="">
                                    {L(
                                      `Default (${ROLE_LABELS[member.role].label_en})`,
                                      `ডিফল্ট (${ROLE_LABELS[member.role].label_bn})`,
                                    )}
                                  </option>
                                  {assignableRoles.map((entry) => (
                                    <option key={entry} value={entry}>
                                      {L(ROLE_LABELS[entry].label_en, ROLE_LABELS[entry].label_bn)}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  onClick={() => void grantCompany(member, activeGrantCompanyId, draft.roleOverride)}
                                  disabled={busyId === member.userId || !activeGrantCompanyId}
                                  className="ql-btn ql-btn-secondary min-h-9 px-2.5 text-[12px]"
                                >
                                  <Plus size={13} aria-hidden="true" />
                                  {L('Grant client', 'ক্লায়েন্ট যোগ করুন')}
                                </button>
                              </div>
                            ) : null}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="ql-num whitespace-nowrap text-ql-ink-muted">
                      {member.lastLoginAt ? formatInstant(member.lastLoginAt, locale) : L('Never', 'কখনও নয়')}
                    </td>
                    <td>
                      {isSelf ? (
                        <span className="text-[12px] text-ql-ink-subtle">{L('Your account', 'আপনার অ্যাকাউন্ট')}</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPendingAction({ kind: 'remove', member })}
                          disabled={busyId === member.userId}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-ql-control border border-ql-danger/40 px-3 text-[12px] font-semibold text-ql-danger transition hover:bg-ql-danger-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus disabled:opacity-50"
                        >
                          {busyId === member.userId ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <Trash2 size={13} aria-hidden="true" />}
                          {L('Remove', 'সরান')}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </DataTableContainer>

      <DataTableContainer
        className="shadow-card"
        header={
          <div>
            <h2 className="text-[16px] font-semibold text-ql-ink">{L('Pending invitations', 'অপেক্ষমাণ আমন্ত্রণ')}</h2>
            <p className="mt-0.5 text-[13px] text-ql-ink-muted">{L('Single-use links expire automatically. Resending rotates the link.', 'একক-ব্যবহারের লিংক স্বয়ংক্রিয়ভাবে মেয়াদোত্তীর্ণ হয়। আবার পাঠালে লিংক পরিবর্তিত হয়।')}</p>
          </div>
        }
      >
        {invitations.length === 0 ? (
          <p className="px-4 py-6 text-[14px] text-ql-ink-muted">{L('No invitations yet.', 'এখনও কোনো আমন্ত্রণ নেই।')}</p>
        ) : (
          <table className="ql-table w-full min-w-[720px]">
            <caption className="sr-only">{L('Pending team invitations', 'অপেক্ষমাণ টিম আমন্ত্রণ')}</caption>
            <thead>
              <tr>
                <th scope="col">{L('Email', 'ইমেইল')}</th>
                <th scope="col">{L('Role', 'ভূমিকা')}</th>
                <th scope="col">{L('Status', 'অবস্থা')}</th>
                <th scope="col">{L('Expires', 'মেয়াদ')}</th>
                <th scope="col">{L('Actions', 'কার্যক্রম')}</th>
              </tr>
            </thead>
            <tbody>
              {invitations.map((invitation) => (
                <tr key={invitation.id}>
                  <td className="font-medium text-ql-ink">{invitation.email}</td>
                  <td className="text-ql-ink-muted">{L(ROLE_LABELS[invitation.role].label_en, ROLE_LABELS[invitation.role].label_bn)}</td>
                  <td>
                    <span className={`ql-badge ${invitation.status === 'PENDING' ? 'ql-badge-warn' : 'ql-badge-neutral'}`}>
                      {teamStatusLabel(invitation.status, locale)}
                    </span>
                  </td>
                  <td className="ql-num whitespace-nowrap text-ql-ink-muted">{formatInstant(invitation.expiresAt, locale)}</td>
                  <td>
                    {invitation.status === 'PENDING' ? (
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => void resend(invitation)}
                          disabled={busyId === invitation.id}
                          className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]"
                        >
                          {busyId === invitation.id ? <Loader2 size={13} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={13} aria-hidden="true" />}
                          {L('Resend', 'আবার পাঠান')}
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingAction({ kind: 'revoke', invitation })}
                          disabled={busyId === invitation.id}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-ql-control border border-ql-danger/40 px-3 text-[12px] font-semibold text-ql-danger transition hover:bg-ql-danger-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus disabled:opacity-50"
                        >
                          <Trash2 size={13} aria-hidden="true" /> {L('Revoke', 'প্রত্যাহার')}
                        </button>
                      </div>
                    ) : (
                      <span className="text-[12px] text-ql-ink-subtle">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </DataTableContainer>

      <ConfirmDialog
        open={pendingAction !== null}
        locale={locale}
        tone={pendingAction?.kind === 'role' ? 'warning' : 'danger'}
        loading={busyId !== null}
        title={
          pendingAction?.kind === 'role'
            ? L(`Change role for ${pendingAction.member.name}?`, `${pendingAction.member.name}-এর ভূমিকা পরিবর্তন করবেন?`)
            : pendingAction?.kind === 'remove'
              ? L(`Remove ${pendingAction.member.name}?`, `${pendingAction.member.name}-কে সরাবেন?`)
              : pendingAction?.kind === 'revoke-company'
                ? L(
                    `Revoke ${pendingAction.member.name}'s access to ${pendingAction.companyName}?`,
                    `${pendingAction.companyName}-এ ${pendingAction.member.name}-এর প্রবেশাধিকার প্রত্যাহার করবেন?`,
                  )
                : pendingAction?.kind === 'revoke'
                  ? L('Revoke this invitation?', 'এই আমন্ত্রণ প্রত্যাহার করবেন?')
                  : ''
        }
        description={
          pendingAction?.kind === 'role'
            ? L(
                `Set role to ${ROLE_LABELS[pendingAction.nextRole].label_en}. Their existing active sessions will be signed out immediately.`,
                `ভূমিকা ${ROLE_LABELS[pendingAction.nextRole].label_bn}-এ নির্ধারণ করলে তাদের চলমান সেশন সাথে সাথে সাইন আউট হবে।`,
              )
            : pendingAction?.kind === 'remove'
              ? L(
                  'Their active sessions will end and company access will stop immediately.',
                  'তাদের সক্রিয় সেশন শেষ হবে এবং কোম্পানি প্রবেশাধিকার সাথে সাথে বন্ধ হবে।',
                )
              : pendingAction?.kind === 'revoke-company'
                ? L(
                    'Access to this client and its exports stops immediately. Other client assignments remain active unless this is their last client.',
                    'এই ক্লায়েন্ট এবং এর রপ্তানিতে প্রবেশাধিকার সাথে সাথে বন্ধ হবে। এটি শেষ ক্লায়েন্ট না হলে অন্য ক্লায়েন্টের বরাদ্দ সক্রিয় থাকবে।',
                  )
                : pendingAction?.kind === 'revoke'
                  ? L(
                      `The invitation link for ${pendingAction.invitation.email} will stop working immediately.`,
                      `${pendingAction.invitation.email}-এর আমন্ত্রণ লিংক সাথে সাথে অকার্যকর হবে।`,
                    )
                  : undefined
        }
        confirmLabel={
          pendingAction?.kind === 'role'
            ? L('Apply role', 'ভূমিকা প্রয়োগ করুন')
            : pendingAction?.kind === 'remove'
              ? L('Remove member', 'সদস্য সরান')
              : pendingAction?.kind === 'revoke-company'
                ? L('Revoke client access', 'ক্লায়েন্ট প্রবেশাধিকার প্রত্যাহার করুন')
                : L('Revoke invitation', 'আমন্ত্রণ প্রত্যাহার করুন')
        }
        onConfirm={() => void confirmPending()}
        onCancel={() => setPendingAction(null)}
      />
    </div>
  );
}
