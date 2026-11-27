import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Building2, Package, Users, Warehouse } from 'lucide-react';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { useAuth } from '../../auth/AuthContext';
import { Notice } from '../setup/setupUi';
import { PageHeader } from '../../shell/PageHeader';
import { PartyPanel } from './PartyPanel';
import { ItemPanel } from './ItemPanel';
import { BranchPanel, WarehousePanel } from './LocationPanels';

type TabKey = 'PARTIES' | 'ITEMS' | 'WAREHOUSES' | 'BRANCHES';
const TAB_KEYS: readonly TabKey[] = ['PARTIES', 'ITEMS', 'WAREHOUSES', 'BRANCHES'];

function tabFromQuery(value: string | null): TabKey | null {
  return value && (TAB_KEYS as readonly string[]).includes(value) ? (value as TabKey) : null;
}

const TABS: Array<{ key: TabKey; en: string; bn: string; icon: typeof Users }> = [
  { key: 'PARTIES', en: 'Parties', bn: 'পক্ষ', icon: Users },
  { key: 'ITEMS', en: 'Items', bn: 'আইটেম', icon: Package },
  { key: 'WAREHOUSES', en: 'Warehouses', bn: 'গুদাম', icon: Warehouse },
  { key: 'BRANCHES', en: 'Branches', bn: 'শাখা', icon: Building2 },
];

export default function MasterDataPage() {
  const { locale } = usePreferences();
  const auth = useAuth();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedTab = tabFromQuery(searchParams.get('tab'));
  const requestedSearch = searchParams.get('search') ?? '';
  const [tab, setTab] = useState<TabKey>(requestedTab ?? 'PARTIES');
  const company = auth.activeCompany;
  const visibleTabs = TABS.filter(
    (entry) => !(auth.pilotScopeProfile === 'service_sme' && entry.key === 'WAREHOUSES'),
  );

  useEffect(() => {
    if (requestedTab && visibleTabs.some((entry) => entry.key === requestedTab)) {
      setTab(requestedTab);
    } else if (!visibleTabs.some((entry) => entry.key === tab)) {
      setTab('PARTIES');
    }
  }, [requestedTab, tab, visibleTabs]);

  const selectTab = (key: TabKey) => {
    setTab(key);
    const next = new URLSearchParams(searchParams);
    next.set('tab', key);
    next.delete('search');
    setSearchParams(next, { replace: true });
  };

  if (!company) {
    return <Notice message={L('Select an active company to manage master data.', 'মাস্টার ডেটা পরিচালনা করতে একটি সক্রিয় কোম্পানি নির্বাচন করুন।')} tone="warning" />;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        eyebrow={L('Master Registry & Directory', 'মাস্টার রেজিস্ট্রি ও ডিরেক্টরি')}
        title={L('Parties, items and stock locations', 'পক্ষ, আইটেম ও স্টক অবস্থান')}
        description={L(
          'Manage customers, suppliers, products, warehouses, and branches cleanly in one place. Records linked to past invoices or stock are archived instead of deleted so history stays complete.',
          'গ্রাহক, সরবরাহকারী, পণ্য, গুদাম ও শাখা এক জায়গা থেকে পরিচালনা করুন। পূর্বের চালান বা স্টকের সাথে যুক্ত রেকর্ড মুছে না ফেলে নিষ্ক্রিয় করা হয় যাতে ইতিহাস অক্ষুণ্ণ থাকে।',
        )}
        meta={
          <>
            <span className="ql-badge ql-badge-brand">{company.legalName}</span>
            <span className="ql-badge ql-badge-neutral">{humanizeEnumLabel(company.role, locale)}</span>
          </>
        }
      />
      <nav className="ql-card flex flex-wrap items-center gap-1.5 bg-ql-surface-muted/45 p-2" aria-label={L('Master data sections', 'মাস্টার ডেটা বিভাগ')}>
        {visibleTabs.map((entry) => {
          const Icon = entry.icon;
          const active = tab === entry.key;
          return (
            <button
              key={entry.key}
              type="button"
              aria-current={active ? 'page' : undefined}
              onClick={() => selectTab(entry.key)}
              className={`inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-[13px] font-semibold transition-colors ${
                active ? 'bg-ql-brand text-ql-brand-ink shadow-sm' : 'text-ql-ink-muted hover:bg-ql-surface hover:text-ql-ink'
              }`}
            >
              <Icon size={15} aria-hidden />
              {L(entry.en, entry.bn)}
            </button>
          );
        })}
      </nav>

      {tab === 'PARTIES' ? <PartyPanel initialSearch={requestedSearch} /> : null}
      {tab === 'ITEMS' ? <ItemPanel initialSearch={requestedSearch} /> : null}
      {tab === 'WAREHOUSES' ? <WarehousePanel /> : null}
      {tab === 'BRANCHES' ? <BranchPanel /> : null}
    </div>
  );
}
