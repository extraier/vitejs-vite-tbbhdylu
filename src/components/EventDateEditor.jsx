import { useEffect, useState } from 'react';

// The create form does not ask for a date, and 婚禮設定 used to have
// no date field, so new events were stamped 2027-01-01. This editor
// writes only a date the couple picks. Clearing it stores an empty
// string rather than another invented date.
//
// The control is year-month-day on purpose. <input type="date"> follows
// the browser/OS locale, so a US locale shows mm/dd/yyyy even for Hong
// Kong couples. Three fields in 年-月-日 order always read yyyy-mm-dd.

export function partsFromIso(iso) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  if (!match) return { year: '', month: '', day: '' };
  return { year: match[1], month: match[2], day: match[3] };
}

export function isoFromParts(year, month, day) {
  if (!year && !month && !day) return '';
  if (!/^\d{4}$/.test(year) || !/^\d{1,2}$/.test(month) || !/^\d{1,2}$/.test(day)) return null;
  const monthNum = Number(month);
  const dayNum = Number(day);
  if (monthNum < 1 || monthNum > 12 || dayNum < 1 || dayNum > 31) return null;
  const iso = `${year}-${String(monthNum).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
  const parsed = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return null;
  if (
    parsed.getFullYear() !== Number(year) ||
    parsed.getMonth() + 1 !== monthNum ||
    parsed.getDate() !== dayNum
  ) {
    return null;
  }
  return iso;
}

export function EventDateEditor({ date, onSave, onToast }) {
  const stored = date || '';
  const initial = partsFromIso(stored);
  const [year, setYear] = useState(initial.year);
  const [month, setMonth] = useState(initial.month);
  const [day, setDay] = useState(initial.day);
  const [busy, setBusy] = useState(false);
  const composed = isoFromParts(year, month, day);
  const dirty = composed !== null && composed !== stored;

  useEffect(() => {
    const next = partsFromIso(date || '');
    setYear(next.year);
    setMonth(next.month);
    setDay(next.day);
  }, [date]);

  const save = async () => {
    if (!dirty || busy || composed === null) return;
    setBusy(true);
    try {
      await onSave(composed);
      onToast?.('✅ 已儲存預定日期');
    } catch {
      onToast?.('❌ 預定日期儲存失敗，請稍後再試');
    } finally {
      setBusy(false);
    }
  };

  let status = '未設定。請選擇日期，或者留空。';
  if (composed === null) status = '日期唔正確，請用年-月-日。';
  else if (composed && dirty) status = '選擇日期後按儲存';
  else if (!dirty && stored) status = '已儲存';

  const onDigits = (setter, maxLen) => (event) => {
    setter(event.target.value.replace(/\D/g, '').slice(0, maxLen));
  };

  return (
    <section className="mb-6 bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
      <h3 className="text-sm font-bold text-slate-700 mb-3" id="event-date-label">預定日期</h3>
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div
          role="group"
          aria-labelledby="event-date-label"
          lang="zh-HK"
          className="flex items-center gap-1.5"
        >
          <DatePart
            label="年"
            value={year}
            maxLength={4}
            placeholder="yyyy"
            width="w-20"
            onChange={onDigits(setYear, 4)}
          />
          <span className="text-slate-400" aria-hidden="true">-</span>
          <DatePart
            label="月"
            value={month}
            maxLength={2}
            placeholder="mm"
            width="w-14"
            onChange={onDigits(setMonth, 2)}
          />
          <span className="text-slate-400" aria-hidden="true">-</span>
          <DatePart
            label="日"
            value={day}
            maxLength={2}
            placeholder="dd"
            width="w-14"
            onChange={onDigits(setDay, 2)}
          />
        </div>
        <button
          type="button"
          onClick={save}
          disabled={!dirty || busy || composed === null}
          className="bg-rose-600 text-white text-sm font-bold px-4 py-2 rounded-lg hover:bg-rose-700 disabled:bg-slate-300 disabled:cursor-not-allowed"
        >
          {!dirty && stored ? '已儲存' : '儲存日期'}
        </button>
      </div>
      <p className="mt-2 text-[11px] text-slate-400">格式：年-月-日（yyyy-mm-dd）。{status}</p>
    </section>
  );
}

function DatePart({ label, value, maxLength, placeholder, width, onChange }) {
  return (
    <label className={`flex items-center gap-1 ${width}`}>
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-label={label}
        maxLength={maxLength}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        className="w-full p-2.5 border border-slate-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-rose-300"
      />
      <span className="text-xs font-bold text-slate-500" aria-hidden="true">{label}</span>
    </label>
  );
}
