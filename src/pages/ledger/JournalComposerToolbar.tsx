import { Save, Send, UploadCloud } from 'lucide-react';

type Props = {
  L: (en: string, bn: string) => string;
  busy: 'SAVE' | 'SUBMIT' | 'POST' | null;
  canPost: boolean;
  onCancel: () => void;
  run: (action: 'SAVE' | 'SUBMIT' | 'POST') => Promise<void>;
};

export function JournalComposerToolbar({ L, busy, canPost, onCancel, run }: Props) {
  return (
    <>
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void run('SAVE')}
          disabled={!canPost || busy !== null}
          className="ql-btn ql-btn-secondary min-h-11 text-[13px]"
        >
          <Save size={15} /> {busy === 'SAVE' ? L('Saving…', 'সংরক্ষণ হচ্ছে…') : L('Save draft', 'খসড়া সংরক্ষণ')}
        </button>
        <button
          type="button"
          onClick={() => void run('SUBMIT')}
          disabled={!canPost || busy !== null}
          className="ql-btn ql-btn-secondary min-h-11 text-[13px]"
        >
          <Send size={15} /> {busy === 'SUBMIT' ? L('Submitting…', 'জমা হচ্ছে…') : L('Submit', 'জমা দিন')}
        </button>
        <button
          type="button"
          onClick={() => void run('POST')}
          disabled={!canPost || busy !== null}
          className="ql-btn ql-btn-primary min-h-11 text-[13px]"
        >
          <UploadCloud size={15} />{' '}
          {busy === 'POST' ? L('Posting…', 'পোস্ট হচ্ছে…') : L('Post to ledger', 'লেজারে পোস্ট')}
        </button>
        <button
          type="button"
          onClick={onCancel}
          disabled={busy !== null}
          className="ql-btn ql-btn-ghost min-h-11 text-[13px]"
        >
          {L('Cancel', 'বাতিল')}
        </button>
      </div>
    </>
  );
}
