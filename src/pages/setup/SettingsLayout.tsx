import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { canAccessSection, SECTION_BY_KEY, type SectionKey } from '../../shell/navigation';

const views: ReadonlyArray<{ path: string; section: SectionKey; en: string; bn: string }> = [
  { path: 'company', section: 'SETUP', en: 'Company', bn: 'কোম্পানি' },
  { path: 'tax', section: 'SETUP', en: 'Tax & compliance', bn: 'কর ও সম্মতি' },
  { path: 'team', section: 'TEAM', en: 'Team & access', bn: 'টিম ও প্রবেশাধিকার' },
  { path: 'security', section: 'ACCOUNT', en: 'Security', bn: 'নিরাপত্তা' },
  { path: 'integrations', section: 'SETUP', en: 'Integrations', bn: 'ইন্টিগ্রেশন' },
  { path: 'account', section: 'ACCOUNT', en: 'Account', bn: 'অ্যাকাউন্ট' },
];

export function SettingsLayout() {
  const auth = useAuth();
  const { locale } = usePreferences();
  return (
    <div className="space-y-4">
      <nav className="ql-tab-bar" aria-label={localized(locale, 'Settings', 'সেটিংস')}>
        {views
          .filter(({ section }) => canAccessSection(SECTION_BY_KEY[section], auth))
          .map((view) => (
            <NavLink
              end
              to={view.path}
              key={view.path}
              className="ql-tab-item aria-[current=page]:text-ql-ink aria-[current=page]:underline aria-[current=page]:decoration-ql-accent aria-[current=page]:underline-offset-4"
            >
              {localized(locale, view.en, view.bn)}
            </NavLink>
          ))}
      </nav>
      <Outlet />
    </div>
  );
}
