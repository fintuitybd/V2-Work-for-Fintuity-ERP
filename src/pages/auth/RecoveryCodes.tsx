export type Translate = (en: string, bn: string) => string;

export function RecoveryCodes({ codes, L, onDone }: { codes: string[]; L: Translate; onDone: () => void }) {
  return (
    <div className="space-y-3" role="status">
      <h3 className="font-semibold text-ql-ink">{L('Save your recovery codes', 'পুনরুদ্ধার কোডগুলো সংরক্ষণ করুন')}</h3>
      <p className="text-[13px] text-ql-ink-muted">
        {L(
          'Keep these somewhere private. Each works once and replaces any previous set.',
          'কোডগুলো গোপন স্থানে রাখুন। প্রতিটি একবার ব্যবহারযোগ্য। আগের কোডগুলো আর কাজ করবে না।',
        )}
      </p>
      <ul className="grid gap-2 rounded-ql-control bg-ql-surface-muted p-3 font-mono text-[13px] text-ql-ink">
        {codes.map((code) => (
          <li className="break-all" key={code}>
            {code}
          </li>
        ))}
      </ul>
      <button type="button" className="ql-btn ql-btn-primary" onClick={onDone}>
        {L('I saved my codes', 'কোডগুলো সংরক্ষণ করেছি')}
      </button>
    </div>
  );
}
