'use strict';
/* ============ الحسنات — PWA ============ */

/* ---------- helpers ---------- */
const AR_D = '٠١٢٣٤٥٦٧٨٩';
const ar = (v) => String(v).replace(/[0-9]/g, (d) => AR_D[+d]);
const pad2 = (n) => String(n).padStart(2, '0');
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const $ = (sel) => document.querySelector(sel);
const root = document.getElementById('root');
const APP_V = '1.1.49'; // must match VERSION in sw.js — shown on home so a device can say which build it runs

const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

/* ---------- المواظبة (streaks) ----------
   A day is the phone's own calendar day, never UTC, so a counter turns over with his day.
   Every daily challenge keeps its own record: { lastDay, streak, best, recovered }.
   A record stays alive while its last day is today or yesterday (yesterday can still be extended today);
   a whole missed day ends it, and the best number stays on screen so nothing looks erased. */
const DayKey = {
    /* same unpadded shape the app already stores ('2026-12-9'), so old and new records stay comparable */
    of(d) { const x = d ? new Date(d) : new Date(); return x.getFullYear() + '-' + (x.getMonth() + 1) + '-' + x.getDate(); },
    today() { return this.of(); },
    shift(key, n) { const p = String(key).split('-').map(Number); return this.of(new Date(p[0], p[1] - 1, p[2] + n)); },
    /* a padded form for set arithmetic, so '2026-12-9' and '2026-12-09' can never look like different days */
    canon(k) { const m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(String(k || '')); return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : ''; },
    same(a, b) { const ca = this.canon(a); return !!ca && ca === this.canon(b); },
    isAfter(a, b) { const ca = this.canon(a), cb = this.canon(b); return !!ca && !!cb && ca > cb; },
};
const CH_GOALS = { istighfar: 100, tasbih: 100, tahlil: 100, salawat: 1 };
/* Omar (13 Dec): a counter never shows a single day. Anyone who has completed a challenge
   starts its streak at two days, and the open counter starts at two as well. The credit is a
   starting balance only: it is not a dated completion and it is not a recovered day. */
const STREAK_MIN = 2;
const dayWord = (n) => (n === 1 ? 'يوم' : n === 2 ? 'يومين' : n <= 10 ? 'أيام' : 'يومًا');

const Streaks = {
    KEY: 'hasanat.cstreak.v1',
    all() { const v = store.get(this.KEY, null); return (v && typeof v === 'object') ? v : {}; },
    rec(k) { const r = this.all()[k]; return (r && typeof r === 'object') ? r : null; },
    alive(k) {
        const r = this.rec(k);
        if (!r || !r.lastDay) return 0;
        const t = DayKey.today();
        const n = (DayKey.same(r.lastDay, t) || DayKey.same(r.lastDay, DayKey.shift(t, -1))) ? (r.streak || 0) : 0;
        return n > 0 ? Math.max(n, STREAK_MIN) : 0;
    },
    best(k) { const r = this.rec(k); const b = r ? (r.best || 0) : 0; return b > 0 ? Math.max(b, STREAK_MIN) : 0; },
    recovered(k) { const r = this.rec(k); return r ? (r.recovered || 0) : 0; },
    /* finishing challenge k today: tapping again the same day changes nothing, yesterday adds one, an older day restarts at 1 */
    hit(k) {
        const t = DayKey.today(), all = this.all();
        const r = (all[k] && typeof all[k] === 'object') ? all[k] : { lastDay: '', streak: 0, best: 0 };
        if (!DayKey.same(r.lastDay, t)) {
            r.streak = Math.max(DayKey.same(r.lastDay, DayKey.shift(t, -1)) ? (r.streak || 0) + 1 : 1, STREAK_MIN);
            r.lastDay = t;
        }
        r.best = Math.max(r.best || 0, r.streak || 0);
        all[k] = r;
        store.set(this.KEY, all);
        return r;
    },
    /* One-time rebuild for a device that already carries history from the builds before per-challenge counters.
       Only a dated record that proves a challenge's own target was reached may credit that challenge, and the
       only such record the old builds left on a device is hasanat.challenge.v1: one day (the last day a challenge
       was tapped) with that day's counts. So at most that one day is restored per challenge, which is exactly the
       "finished yesterday, finishing again today should say two" case.
       The old overall counter hasanat.streak.v1 is deliberately NOT used here: it also advanced from a finished
       wheel, so it cannot prove which challenge was completed on which day. It is left untouched and shown on its
       own as the old app-wide streak. Visits and side activities (adhkar, secret cards, the deed map, garden
       watering) are not proof of a finished challenge either. A day with no record stays empty rather than guessed.
       Runs once: the new key existing means this device is already migrated. */
    recover() {
        if (store.get(this.KEY, null)) return { restored: 0 };
        const ch = store.get('hasanat.challenge.v1', null) || {};
        const all = {};
        if (ch.day) Object.keys(CH_GOALS).forEach((k) => {
            if ((ch[k] || 0) < CH_GOALS[k]) return;               // that day's own counts must reach the challenge's own target
            all[k] = { lastDay: ch.day, streak: 1, best: 1, recovered: 1 };
        });
        store.set(this.KEY, all);
        return { restored: Object.keys(all).length ? 1 : 0 };
    },
};

/* the garden's single overall counter: any finished challenge, or a finished wheel, counts that day once */
const DayStreak = {
    KEY: 'hasanat.streak.v1',
    get() { const v = store.get(this.KEY, null); return (v && typeof v === 'object') ? v : { lastDay: '', streak: 0 }; },
    live() {
        const s = this.get();
        if (!s.lastDay) return 0;
        const t = DayKey.today();
        return (DayKey.same(s.lastDay, t) || DayKey.same(s.lastDay, DayKey.shift(t, -1))) ? (s.streak || 0) : 0;
    },
    hit() {
        const t = DayKey.today(), s = this.get();
        if (DayKey.same(s.lastDay, t)) return;
        store.set(this.KEY, { lastDay: t, streak: DayKey.same(s.lastDay, DayKey.shift(t, -1)) ? (s.streak || 0) + 1 : 1 });
    },
};

/* App-open streak: the days in a row the app was opened, whatever was done inside.
   Counted once per day at boot, and it is what the garden grows on now.
   Omar (13 Dec): anyone who opens the app starts at two days, never one, and a saved
   higher number always wins. This is only the open counter: it is not a recovered
   date and it never touches the per-challenge streaks. */
const OPEN_MIN = STREAK_MIN;
const AppStreak = {
    KEY: 'hasanat.openstreak.v1',
    get() { const v = store.get(this.KEY, null); return (v && typeof v === 'object') ? v : { lastDay: '', streak: 0, best: 0 }; },
    live() {
        const s = this.get();
        if (!s.lastDay) return 0;
        const t = DayKey.today();
        const n = (DayKey.same(s.lastDay, t) || DayKey.same(s.lastDay, DayKey.shift(t, -1))) ? (s.streak || 0) : 0;
        return n > 0 ? Math.max(n, OPEN_MIN) : 0;
    },
    /* called once at boot: the first open of a day adds it, later opens the same day change nothing */
    open() {
        const t = DayKey.today(), s = this.get();
        if (DayKey.same(s.lastDay, t)) return s;
        const streak = Math.max(DayKey.same(s.lastDay, DayKey.shift(t, -1)) ? (s.streak || 0) + 1 : 1, OPEN_MIN);
        const rec = { lastDay: t, streak, best: Math.max(s.best || 0, streak) };
        store.set(this.KEY, rec);
        return rec;
    },
    /* One-time rebuild of the open days from the dated records the device already holds.
       Each of these can only exist if the app was opened that day: the last challenge day, every day a secret
       card was opened, the last day the garden was watered, every dated deed, and the days inside the old
       overall streak (it only moved from actions taken inside the app). Only a run of consecutive days counts as
       a streak: the walk starts at the most recent recorded day and stops at the first gap, so scattered days
       never turn into a longer number than the records prove. */
    recover() {
        if (store.get(this.KEY, null)) return { days: 0 };
        const days = new Set();
        const add = (k) => { const c = DayKey.canon(k); if (c) days.add(c); };
        const ch = store.get('hasanat.challenge.v1', null) || {}; add(ch.day);
        const sec = store.get('hasanat.secrets.v1', null) || {}; Object.keys(sec).forEach(add);
        const g = store.get('hasanat.garden.v1', null) || {}; add(g.lastWater);
        const deeds = store.get('hasanat.deeds.v1', []);
        if (Array.isArray(deeds)) deeds.forEach((d) => { if (d && d.at) add(DayKey.of(new Date(d.at))); });
        const old = store.get('hasanat.streak.v1', null) || {};
        if (old.lastDay && old.streak > 0) for (let i = 0; i < old.streak; i++) add(DayKey.shift(old.lastDay, -i));
        let latest = '';
        days.forEach((k) => { if (!latest || k > latest) latest = k; });   // canonical keys sort correctly as text
        let n = 0;
        if (latest) { n = 1; while (days.has(DayKey.canon(DayKey.shift(latest, -n)))) n++; }
        const parts = latest ? latest.split('-').map(Number) : null;
        const lastDay = parts ? parts[0] + '-' + parts[1] + '-' + parts[2] : '';
        store.set(this.KEY, lastDay ? { lastDay, streak: n, best: n, recovered: n } : { lastDay: '', streak: 0, best: 0 });
        return { days: n };
    },
};

/* Milestones for actual app use. The display counter includes starter credit and is separate.
   Of the older aggregate open streak, only its last saved date is used for this tracker. */
const OPEN_MILESTONES = {
    7: ['مبروك! كملت أسبوع', 'فتحت التطبيق ٧ أيام ورا بعض.',
        'كمّل، الجنة تستاهل. وافتكر عمر في دعائك', 2, 1, 'بطل الأسبوع'],
    14: ['ما شاء الله! كملت أسبوعين', 'فتحت التطبيق ١٤ يوم ورا بعض.',
        'كل يوم رجعت فيه كان خطوة. خليك ثابت ولو بذكر بسيط، الجنة تستاهل إنك تكمّل. وادعي لعمر بالهداية والثبات', 4, 3, 'بطل الأسبوعين'],
    21: ['عاش! كملت ٣ أسابيع', 'فتحت التطبيق ٢١ يوم ورا بعض.',
        '٣ أسابيع من المواظبة، يوم ورا يوم. خلّي لك ذكر ترجع له حتى في الأيام الزحمة. الجنة تستاهل، وربنا يثبّتك. وخد لحظة تدعي لعمر بالهداية والقبول', 5, 4, 'بطل الـ٣ أسابيع'],
    30: ['ما شاء الله! كملت شهر كامل', 'فتحت التطبيق ٣٠ يوم ورا بعض.',
        'من خطوة صغيرة لـ٣٠ يوم من المواظبة. خلّي لك كل يوم وقت للذكر، ولو دقيقة، وابدأ شهر جديد بنفس الهمة. الجنة تستاهل، وربنا يتقبّل منك. وافتكر عمر في دعائك وادعيله بالهداية والثبات وحُسن الخاتمة', 6, 5, 'بطل الشهر'],
    60: ['يا بطل! شهرين من المواظبة', 'فتحت التطبيق ٦٠ يوم ورا بعض.',
        '٦٠ يوم من الرجوع ولو في يوم طويل أو مزدحم. حافظ على الحاجات الصغيرة اللي قدرت تثبت عليها، واختار ذكر بسيط تكمّل بيه الشهر الجاي. الجنة تستاهل، وربنا يبارك لك في وقتك. وادعي لعمر بالهداية والثبات وحُسن الخاتمة', 7, 6, 'بطل الشهرين'],
    90: ['ما شاء الله! ٣ شهور من المواظبة', 'فتحت التطبيق ٩٠ يوم ورا بعض.',
        'تلات شهور بدأت بفتحة واحدة. خليك ماشي خطوة بخطوة، وخلي الذكر عادة ترجع لها حتى لو اليوم اتقلب عليك. فرحتك بالنهارده بداية لطريق أطول، والجنة تستاهل. ربنا يتقبّل منك ويعينك على الاستمرار، وافتكر عمر في دعوة صادقة بالهداية والثبات وحُسن الخاتمة', 8, 7, 'بطل الـ٣ شهور'],
};
const OpenMilestones = {
    KEY: 'hasanat.openmilestones.v1',
    recover(savedOpen) {
        if (store.get(this.KEY, null)) return;
        const today = DayKey.today(), days = new Set();
        const add = (k) => {
            const c = DayKey.canon(k);
            if (c && DayKey.same(c, DayKey.shift(c, 0)) && !DayKey.isAfter(c, today)) days.add(c);
        };
        const read = (n) => store.get('hasanat.' + n + '.v1', null) || {};
        const addStamp = (at) => { if (typeof at === 'number' && at > 0 && Number.isFinite(at)) add(DayKey.of(new Date(at))); };
        add(today); // current verified visit
        add(savedOpen.lastDay); // the aggregate open number is NOT evidence of extra dates
        add(read('challenge').day);
        add(read('garden').lastWater);
        add(read('mood').day);
        add(read('wheel').day);
        Object.keys(read('secrets')).forEach(add);
        Object.values(read('seerah')).forEach(addStamp);
        Object.values(read('cstreak')).forEach((r) => { if (r) add(r.lastDay); });
        Object.values(read('dhikr')).forEach((r) => { if (r) add(r.day); });
        const deeds = read('deeds');
        if (Array.isArray(deeds)) deeds.forEach((d) => { if (d) addStamp(d.at); });
        const old = read('streak'); // this counter advanced only from challenge/wheel activity, without starter credit
        if (Number.isSafeInteger(old.streak) && DayKey.canon(old.lastDay) && !DayKey.isAfter(old.lastDay, today)) {
            for (let i = 0; i < Math.min(old.streak, 10000); i++) add(DayKey.shift(old.lastDay, -i));
        }
        let proved = 1;
        while (days.has(DayKey.canon(DayKey.shift(today, -proved)))) proved++;
        store.set(this.KEY, { lastDay: today, days: Math.min(90, proved), celebrated: 0 });
        const current = AppStreak.get();
        // Merge with the display after counting this open. Keep every higher balance and don't add fictitious dates.
        if (DayKey.same(current.lastDay, today) && proved > Math.max(OPEN_MIN, Number(current.streak) || 0)) {
            store.set(AppStreak.KEY, { ...current, streak: proved, best: Math.max(Number(current.best) || 0, proved), recovered: proved });
        }
    },
    track() {
        const today = DayKey.today();
        const prev = store.get(this.KEY, null) || { lastDay: '', days: 0 };
        if (prev.celebrated === 90 || DayKey.same(prev.lastDay, today) || DayKey.isAfter(prev.lastDay, today)) return;
        const days = DayKey.same(prev.lastDay, today) ? (prev.days || 1)
            : DayKey.same(prev.lastDay, DayKey.shift(today, -1)) ? Math.min(90, (prev.days || 1) + 1) : 1;
        store.set(this.KEY, { lastDay: today, days, celebrated: prev.celebrated || 0, awardedDay: prev.awardedDay });
    },
    banner() {
        const prev = store.get(this.KEY, null);
        const today = DayKey.today();
        const item = prev && DayKey.same(prev.lastDay, today) && (prev.days > (prev.celebrated || 0) || DayKey.same(prev.awardedDay, today)) && OPEN_MILESTONES[prev.days];
        const banner = $('#open-week-banner');
        banner.hidden = !item;
        if (item) {
            banner.dataset.milestone = prev.days;
            $('#open-week-badge').textContent = item[5];
        } else {
            const dialog = $('#open-week');
            if (dialog.open) dialog.close();
        }
    },
    show() {
        if (document.hidden) return;
        const prev = store.get(this.KEY, null);
        if (!prev || prev.days <= (prev.celebrated || 0) || !DayKey.same(prev.lastDay, DayKey.today())) return;
        const item = OPEN_MILESTONES[prev.days];
        const dialog = $('#open-week');
        if (!item || !dialog || dialog.open || typeof dialog.showModal !== 'function') return;
        const [title, detail, next, balloons, fires] = item;
        dialog.dataset.milestone = prev.days;
        $('#open-week-title').textContent = title;
        $('#open-week-detail').textContent = detail;
        $('#open-week-next').textContent = next;
        const art = (n, kind) => Array.from({ length: n }, (_, i) => {
            const el = document.createElement('span');
            el.className = kind;
            const icon = document.getElementById('milestone-' + kind);
            el.append(icon.content.cloneNode(true));
            el.style.setProperty('--i', i);
            return el;
        });
        $('#open-week-balloons').replaceChildren(...art(balloons, 'week-balloon'));
        $('#open-week-fires').replaceChildren(...art(fires, 'week-fire'));
        dialog.showModal();
        store.set(this.KEY, { ...prev, celebrated: prev.days, awardedDay: prev.lastDay });
    },
};

const DATA = { quran: null, adhkar: null, nawawi: null, asma: null, tafsir: null, tajweed: null, ramadan: null, moods: null, garden: null, secrets: null, stories: null, duas: null, seerah: null, sahaba: null };
async function loadCore() {
    const names = ['adhkar', 'nawawi', 'asma', 'ramadan', 'moods', 'garden', 'secrets', 'stories', 'duas'];
    const res = await Promise.all(names.map((n) => fetch('data/' + n + '.json').then((r) => r.json())));
    names.forEach((n, i) => { DATA[n] = res[i]; });
}
// bump a version when that file's content changes so cached devices re-download just that file
const DATA_V = { quran: '', tafsir: '', 'tajweed-pages': '', seerah: '8', sahaba: '6' };
async function loadBig() {
    const names = ['quran', 'tafsir', 'tajweed-pages', 'seerah', 'sahaba'];
    const res = await Promise.all(names.map((n) => fetch('data/' + n + '.json' + (DATA_V[n] ? '?v=' + DATA_V[n] : '')).then((r) => r.json())));
    DATA.quran = res[0]; DATA.tafsir = res[1]; DATA.tajweed = res[2]; DATA.seerah = res[3]; DATA.sahaba = res[4];
    render();
}

/* ---------- prayer times (Egyptian General Authority of Survey) ---------- */
const LAT = 30.0444, LNG = 31.2357;
const RAD = Math.PI / 180;
const fixA = (a) => ((a % 360) + 360) % 360;
const fixH = (h) => ((h % 24) + 24) % 24;
function julian(y, m, d) {
    if (m <= 2) { y -= 1; m += 12; }
    const A = Math.floor(y / 100), B = 2 - A + Math.floor(A / 4);
    return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
}
function sunPos(jd) {
    const D = jd - 2451545;
    const g = fixA(357.529 + 0.98560028 * D) * RAD;
    const q = fixA(280.459 + 0.98564736 * D);
    const L = fixA(q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
    const e = (23.439 - 0.00000036 * D) * RAD;
    const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD / 15;
    return { eqt: q / 15 - fixH(ra), decl: Math.asin(Math.sin(e) * Math.sin(L)) / RAD };
}
function angleTime(angle, jd, morning) {
    const { eqt, decl } = sunPos(jd);
    const noon = fixH(12 - eqt);
    const cosT = (-Math.sin(angle * RAD) - Math.sin(decl * RAD) * Math.sin(LAT * RAD)) / (Math.cos(decl * RAD) * Math.cos(LAT * RAD));
    const T = Math.acos(Math.min(1, Math.max(-1, cosT))) / RAD / 15;
    return noon + (morning ? -T : T);
}
function prayerTimes(date) {
    const jd = julian(date.getFullYear(), date.getMonth() + 1, date.getDate()) - LNG / 360;
    const { eqt, decl } = sunPos(jd);
    const noon = fixH(12 - eqt);
    const asrAngle = -Math.atan(1 / (1 + Math.tan(Math.abs(LAT - decl) * RAD))) / RAD;
    const toDate = (h) => {
        const local = h + (-date.getTimezoneOffset() / 60) - LNG / 15;
        return new Date(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() + local * 3600000);
    };
    return {
        fajr: toDate(angleTime(19.5, jd, true)), sunrise: toDate(angleTime(0.833, jd, true)),
        dhuhr: toDate(noon), asr: toDate(angleTime(asrAngle, jd, false)),
        maghrib: toDate(angleTime(0.833, jd, false)), isha: toDate(angleTime(17.5, jd, false)),
    };
}
const PRAYERS = [
    { key: 'fajr', name: 'الفجر' }, { key: 'sunrise', name: 'الشروق' }, { key: 'dhuhr', name: 'الظهر' },
    { key: 'asr', name: 'العصر' }, { key: 'maghrib', name: 'المغرب' }, { key: 'isha', name: 'العشاء' },
];
function nextPrayer(now, times) {
    for (const p of PRAYERS) if (p.key !== 'sunrise' && times[p.key] > now) return { name: p.name, at: times[p.key] };
    const tmr = prayerTimes(new Date(now.getTime() + 86400000));
    return { name: 'الفجر', at: tmr.fajr };
}
const timeFmt = new Intl.DateTimeFormat('ar-EG', { hour: 'numeric', minute: '2-digit', hour12: true });
const hijriFmt = new Intl.DateTimeFormat('ar-EG-u-ca-islamic-umalqura', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const hijriMonthFmt = new Intl.DateTimeFormat('ar-EG-u-ca-islamic-umalqura', { month: 'long', year: 'numeric' });
const hijriNumFmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { day: 'numeric', month: 'numeric', year: 'numeric' });
const gregFmt = new Intl.DateTimeFormat('ar-EG', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const clockFmt = new Intl.DateTimeFormat('ar-EG', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
function hijriParts(d) {
    const parts = {};
    for (const p of hijriNumFmt.formatToParts(d)) parts[p.type] = p.value;
    return { day: +parts.day, month: +parts.month, year: +parts.year };
}
const WEEKDAYS = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
const QIBLA_BEARING = (() => {
    const la1 = LAT * RAD, la2 = 21.4225 * RAD, dl = (39.8262 - LNG) * RAD;
    const th = Math.atan2(Math.sin(dl), Math.cos(la1) * Math.tan(la2) - Math.sin(la1) * Math.cos(dl));
    return (th / RAD + 360) % 360;
})();

/* ---------- audio catalogue ---------- */
const RECITER = 'محمد صديق المنشاوي';
const AUDIO_SURAHS = [
    { n: 2, ayahs: 286, bytes: 49300048 }, { n: 3, ayahs: 200, bytes: 31244366 },
    { n: 4, ayahs: 176, bytes: 31019138 }, { n: 9, ayahs: 129, bytes: 19493340 },
    { n: 12, ayahs: 111, bytes: 16207080 }, { n: 17, ayahs: 111, bytes: 11523065 },
    { n: 18, ayahs: 110, bytes: 12614722 }, { n: 19, ayahs: 98, bytes: 7592001 },
    { n: 20, ayahs: 135, bytes: 9760583 }, { n: 28, ayahs: 88, bytes: 10647860 },
    { n: 36, ayahs: 83, bytes: 5716672 }, { n: 47, ayahs: 38, bytes: 3873316 },
    { n: 48, ayahs: 29, bytes: 4338974 }, { n: 50, ayahs: 45, bytes: 2674761 },
    { n: 55, ayahs: 78, bytes: 3193402 }, { n: 67, ayahs: 30, bytes: 2499849 },
    { n: 21, ayahs: 112, bytes: 27530463 }, { n: 32, ayahs: 30, bytes: 7180865 },
    { n: 39, ayahs: 75, bytes: 24110299 }, { n: 56, ayahs: 96, bytes: 10043875 },
    { n: 57, ayahs: 29, bytes: 13671757 },
];
AUDIO_SURAHS.sort((a, b) => a.n - b.n);
const TOTAL_AUDIO = AUDIO_SURAHS.reduce((s, x) => s + x.bytes, 0);
const mb = (b) => (b / 1e6).toFixed(1).replace(/\.0$/, '');
const surahName = (n) => (DATA.quran && DATA.quran.surahNames[n]) || 'سورة ' + n;
const surahTitle = (n) => { const s = surahName(n); return /^سُورَة/.test(s) ? s : 'سورة ' + s; };

/* ---------- audio engine ---------- */
const AudioLib = {
    cache: null, pumping: false,
    state: store.get('hasanat.audio.v2', { parts: {}, finished: {}, paused: false }),
    save() { store.set('hasanat.audio.v2', this.state); },
    consented() { const s = this.state; return s.consent === true || (s.consent === undefined && (Object.keys(s.finished || {}).length > 0 || Object.keys(s.parts || {}).length > 0)); },
    cellularBlocked() { const c = navigator.connection; return this.state.wifiOnly !== false && !!c && (c.type === 'cellular' || c.saveData === true); },
    allow() { this.state.consent = true; this.save(); this.pump(); render(); },
    decline() { this.state.consent = false; this.save(); render(); },
    toggleWifi() { this.state.wifiOnly = this.state.wifiOnly === false; this.save(); if (!this.cellularBlocked()) this.pump(); render(); },
    async open() { if (!this.cache) this.cache = await caches.open('hasanat-audio-v1'); return this.cache; },
    doneBytes() {
        let t = 0;
        for (const s of AUDIO_SURAHS) {
            if (this.state.finished[s.n]) t += s.bytes;
            else t += (this.state.parts[s.n] || []).reduce((a, b) => a + b, 0);
        }
        return t;
    },
    allDone() { return AUDIO_SURAHS.every((s) => this.state.finished[s.n]); },
    async pump() {
        if (!this.consented() || this.cellularBlocked()) return;
        if (this.pumping || this.state.paused || !navigator.onLine) return;
        this.pumping = true;
        try {
            await this.open();
            for (const s of AUDIO_SURAHS) {
                if (this.state.paused || !navigator.onLine) break;
                if (this.state.finished[s.n]) continue;
                await this.downloadSurah(s);
            }
            for (const f of EXTRA_AUDIO) {
                if (this.state.paused || !navigator.onLine) break;
                const hit = await this.cache.match(f);
                if (hit) continue;
                const resp = await fetch(f + '?dl=1');
                if (!resp.ok) continue;
                const buf = await resp.arrayBuffer();
                await this.cache.put(f, new Response(buf, { headers: { 'Content-Type': 'audio/mpeg' } }));
                if (f.startsWith('audio/n')) { const nn = parseInt(f.slice(8, -4), 10); NasheedLib.state.done[nn] = true; NasheedLib.save(); }
            }
        } catch (e) { console.warn('pump stopped', e); }
        this.pumping = false;
        patchDl();
    },
    async downloadSurah(s) {
        const PART = 4 * 1024 * 1024;
        const parts = this.state.parts[s.n] || (this.state.parts[s.n] = []);
        let done = parts.reduce((a, b) => a + b, 0);
        const url = 'audio/' + String(s.n).padStart(3, '0') + '.mp3';
        while (done < s.bytes) {
            if (this.state.paused || !navigator.onLine) { this.save(); return; }
            const end = Math.min(done + PART, s.bytes) - 1;
            let resp = await fetch(url + '?dl=1', { headers: { Range: 'bytes=' + done + '-' + end } });
            if (resp.status === 200 && done > 0) {
                // server ignored Range: restart this surah cleanly
                for (let i = 0; i < parts.length; i++) await this.cache.delete(url + '.part' + i);
                parts.length = 0; done = 0; this.save();
                resp = await fetch(url + '?dl=1', { headers: { Range: 'bytes=0-' + (Math.min(PART, s.bytes) - 1) } });
            }
            if (!resp.ok && resp.status !== 206) throw new Error('HTTP ' + resp.status);
            const buf = await resp.arrayBuffer();
            if (buf.byteLength === 0) break;
            await this.cache.put(url + '.part' + parts.length, new Response(buf, { headers: { 'Content-Type': 'audio/mpeg' } }));
            parts.push(buf.byteLength);
            done += buf.byteLength;
            this.save(); patchDl();
            if (buf.byteLength < 1024 * 1024 && done < s.bytes) break; // unexpected short read
        }
        if (done >= s.bytes) {
            const blobs = [];
            for (let i = 0; i < parts.length; i++) {
                const r = await this.cache.match(url + '.part' + i);
                blobs.push(await r.blob());
            }
            await this.cache.put(url, new Response(new Blob(blobs, { type: 'audio/mpeg' }), { headers: { 'Content-Type': 'audio/mpeg', 'Content-Length': String(s.bytes) } }));
            for (let i = 0; i < parts.length; i++) await this.cache.delete(url + '.part' + i);
            delete this.state.parts[s.n];
            this.state.finished[s.n] = true;
            this.save(); patchDl();
        }
    },
    togglePause() { this.state.paused = !this.state.paused; this.save(); if (!this.state.paused) this.pump(); render(); },
};

const EXTRA_AUDIO = ['audio/sfx-page.mp3', 'audio/sfx-wind.mp3', 'audio/n1.mp3', 'audio/n2.mp3', 'audio/n3.mp3', 'audio/n4.mp3', 'audio/n5.mp3', 'audio/n6.mp3', 'audio/n7.mp3', 'audio/n8.mp3', 'audio/n9.mp3', 'audio/n10.mp3', 'audio/n11.mp3', 'audio/n12.mp3', 'audio/n13.mp3', 'audio/n14.mp3', 'audio/n15.mp3'];
const NASHEEDS = [
    { n: 1, title: 'نشيد رمضان ١', note: 'The_Mountain · Pixabay', bytes: 861039 },
    { n: 2, title: 'نشيد رمضان ٢', note: 'The_Mountain · Pixabay', bytes: 1166777 },
    { n: 3, title: 'نشيد رمضان ٣', note: 'The_Mountain · Pixabay', bytes: 919345 },
    { n: 4, title: 'نشيد رمضان ٤', note: 'prettyjohn1 · Pixabay', bytes: 835962 },
    { n: 5, title: 'نشيد رمضان ٥', note: 'prettyjohn1 · Pixabay', bytes: 1067720 },
    { n: 6, title: 'خلفية نشيد إسلامي', note: 'SufiSama99 · Pixabay', bytes: 3134637 },
    { n: 7, title: 'نشيد رمضان (نسخة عربية)', note: 'eusisaku · Pixabay', bytes: 1564461 },
    { n: 8, title: 'فرح (أصوات فقط)', note: 'Fajr John · Pixabay', bytes: 2305715 },
    { n: 9, title: 'خلفية إسلامية - النهاية', note: 'NoCopyrightSound633 · Pixabay', bytes: 1520788 },
    { n: 10, title: 'نشيد اللهم', note: 'u_pkclomjzq7 · Pixabay', bytes: 1919085 },
    { n: 11, title: 'صلاة على النبي', note: 'ejah_music · Pixabay', bytes: 1267821 },
    { n: 12, title: 'نشيد', note: 'abdul2025 · Pixabay', bytes: 1286445 },
    { n: 13, title: 'حبيبُ قلبي', note: 'bineleyas · Pixabay', bytes: 2085741 },
    { n: 14, title: 'عيد مبارك - أصداء روحانية', note: 'NoCopyrightSound633 · Pixabay', bytes: 1472305 },
    { n: 15, title: 'خلفية نشيد ٣٧', note: 'I_read_quran · Pixabay', bytes: 733562 },
];
const nasheedFile = (n) => 'audio/n' + n + '.mp3';
const NasheedLib = {
    state: store.get('hasanat.nasheed.v1', { done: {} }),
    save() { store.set('hasanat.nasheed.v1', this.state); },
    async open() { this.cache = this.cache || await caches.open('hasanat-audio-v1'); },
    async have(n) { await this.open(); return !!(await this.cache.match(nasheedFile(n))); },
    async downloadOne(n) {
        if (!navigator.onLine) return;
        await this.open();
        const resp = await fetch(nasheedFile(n) + '?dl=1');
        if (!resp.ok) return;
        const buf = await resp.arrayBuffer();
        await this.cache.put(nasheedFile(n), new Response(buf, { headers: { 'Content-Type': 'audio/mpeg' } }));
        this.state.done[n] = buf.byteLength; this.save(); patchDl();
    },
};

const Player = {
    audio: new Audio(), current: null,
    init() {
        this.audio.addEventListener('timeupdate', () => this.updateSeek());
        this.audio.addEventListener('ended', () => { if (this.current === 'file' && this.audio.src === MoodQuiet.url) { this.stop(); render(); } else this.next(); });
        this.audio.addEventListener('play', () => this.syncUI());
        this.audio.addEventListener('pause', () => this.syncUI());
    },
    play(n) {
        if (!AudioLib.state.finished[n] && !navigator.onLine) return;
        const s = AUDIO_SURAHS.find((x) => x.n === n);
        this.current = n; this.currentTitle = surahTitle(n); this.currentArtist = RECITER;
        this.audio.src = 'audio/' + String(n).padStart(3, '0') + '.mp3';
        this.audio.play().catch(() => {});
        if ('mediaSession' in navigator) {
            try {
                navigator.mediaSession.metadata = new MediaMetadata({
                    title: surahTitle(n), artist: RECITER, album: 'صدقة يومية',
                    artwork: [{ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }],
                });
                navigator.mediaSession.setActionHandler('play', () => this.audio.play());
                navigator.mediaSession.setActionHandler('pause', () => this.audio.pause());
                navigator.mediaSession.setActionHandler('previoustrack', () => this.prev());
                navigator.mediaSession.setActionHandler('nexttrack', () => this.next());
            } catch {}
        }
        this.syncUI();
        render();
    },
    playFile(url, title, artist) {
        this.current = 'file'; this.currentTitle = title; this.currentArtist = artist || 'نشيد';
        this.audio.src = url;
        this.audio.play().catch(() => {});
        if ('mediaSession' in navigator) {
            try {
                navigator.mediaSession.metadata = new MediaMetadata({ title, artist: this.currentArtist, album: 'صدقة يومية', artwork: [{ src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }] });
                navigator.mediaSession.setActionHandler('play', () => this.audio.play());
                navigator.mediaSession.setActionHandler('pause', () => this.audio.pause());
                navigator.mediaSession.setActionHandler('previoustrack', null);
                navigator.mediaSession.setActionHandler('nexttrack', null);
            } catch {}
        }
        this.syncUI();
        render();
    },
    toggle() {
        if (this.current === 'file') { if (this.audio.paused) this.audio.play().catch(() => {}); else this.audio.pause(); return; }
        if (!this.current) { const first = AUDIO_SURAHS.find((s) => AudioLib.state.finished[s.n]); if (first) this.play(first.n); return; }
        if (this.audio.paused) this.audio.play().catch(() => {}); else this.audio.pause();
    },
    next() { if (typeof this.current !== 'number') return; const i = AUDIO_SURAHS.findIndex((s) => s.n === this.current); const nx = AUDIO_SURAHS.slice(i + 1).find((s) => AudioLib.state.finished[s.n]); if (nx) this.play(nx.n); },
    prev() { if (typeof this.current !== 'number') return; const i = AUDIO_SURAHS.findIndex((s) => s.n === this.current); const pv = [...AUDIO_SURAHS.slice(0, i)].reverse().find((s) => AudioLib.state.finished[s.n]); if (pv) this.play(pv.n); },
    stop() { this.audio.pause(); this.audio.removeAttribute('src'); this.audio.load(); this.current = null; this.currentTitle = null; this.syncUI(); },
    fmt(t) { if (!isFinite(t)) return '٠:٠٠'; const m = Math.floor(t / 60), s = Math.floor(t % 60); return ar(m + ':' + pad2(s)); },
    bar() {
        if (!this.current) return '';
        return `<div class="player-bar">
            <div class="player-title"><span>${esc(this.currentTitle || surahTitle(this.current))}</span><span>${esc(this.currentArtist || RECITER)}</span></div>
            <input type="range" class="seek" id="seek" min="0" max="1000" value="0" dir="ltr">
            <div class="seek-times"><span id="seek-cur">٠:٠٠</span><span id="seek-dur">${this.fmt(this.audio.duration)}</span></div>
            <div class="player-controls">
                ${typeof this.current === 'number' ? `<button class="icon-btn" onclick="Player.prev()" aria-label="السورة السابقة">⏭</button>` : ''}
                <button class="icon-btn is-main" id="play-toggle" onclick="Player.toggle()" aria-label="تشغيل أو إيقاف">${this.audio.paused ? '▶' : '⏸'}</button>
                ${typeof this.current === 'number' ? `<button class="icon-btn" onclick="Player.next()" aria-label="السورة التالية">⏮</button>` : ''}
                <button class="icon-btn" onclick="Player.stop(); render();" aria-label="إيقاف نهائي">⏹</button>
            </div>
        </div>`;
    },
    updateSeek() {
        const sk = $('#seek'); if (!sk || !this.current) return;
        const d = this.audio.duration; if (isFinite(d) && d > 0) sk.value = Math.round((this.audio.currentTime / d) * 1000);
        const cur = $('#seek-cur'), dur = $('#seek-dur');
        if (cur) cur.textContent = this.fmt(this.audio.currentTime);
        if (dur) dur.textContent = this.fmt(d);
    },
    syncUI() {
        const t = $('#play-toggle'); if (t) t.textContent = this.audio.paused ? '▶' : '⏸';
        this.updateSeek();
    },
};
window.Player = Player;
document.addEventListener('input', (e) => {
    if (e.target && e.target.id === 'seek' && Player.current) {
        const d = Player.audio.duration;
        if (isFinite(d)) Player.audio.currentTime = (e.target.value / 1000) * d;
    }
});

/* ---------- shared UI ---------- */
function topbar(title) { return `<div class="topbar"><button class="back-btn" onclick="location.hash='#/'">‹ رجوع</button><span class="topbar-title">${esc(title)}</span></div>`; }

function dhikrListHTML(items, kind) {
    return `<div class="salah-dhikr-list">` + items.map((d, i) => {
        const left = DhikrState.left(kind, i, d.count);
        const done = left === 0;
        return `<div class="salah-dhikr${done ? ' is-done' : ''}">
            <p class="salah-dhikr-text">${esc(d.text)}</p>
            ${d.fadl ? `<p class="salah-dhikr-fadl">${esc(d.fadl)}</p>` : ''}
            <button type="button" class="salah-count-btn" ${done ? 'disabled' : ''} onclick="DhikrState.tap('${kind}',${i},${d.count})">
                ${done ? 'تم، تقبّل الله ✓' : d.count > 1 ? `باقي ${ar(left)} من ${ar(d.count)}` : 'قُلتها ✓'}
            </button>
        </div>`;
    }).join('') + '</div>';
}
const DhikrState = {
    s: {},
    left(kind, i, count) { return (this.s[kind] && this.s[kind][i] != null) ? this.s[kind][i] : count; },
    tap(kind, i, count) {
        this.s[kind] = this.s[kind] || {};
        this.s[kind][i] = Math.max(0, this.left(kind, i, count) - 1);
        render();
    },
    reset(kind) { this.s[kind] = {}; render(); },
};
window.DhikrState = DhikrState;

/* ---------- ختمة رمضان: ٣٠ يوم، جزء كل يوم ---------- */
const Khatma = {
    KEY: 'hasanat.khatma30.v1',
    get state() {
        const hp = hijriParts(new Date());
        const s = store.get(Khatma.KEY, null);
        if (!s || s.year !== hp.year || !s.done) return { year: hp.year, done: {} };
        return s;
    },
    done(day) { return !!Khatma.state.done[day]; },
    toggle(day) {
        const s = Khatma.state;
        if (s.done[day]) delete s.done[day]; else s.done[day] = 1;
        store.set(Khatma.KEY, s);
        render();
    },
    count() { return Object.keys(Khatma.state.done).length; },
    reset() { const hp = hijriParts(new Date()); store.set(Khatma.KEY, { year: hp.year, done: {} }); render(); },
    open(day) {
        const p = juzStartPage(day);
        if (!p) return;
        MushafState.page = p;
        if (location.hash === '#/mushaf') render(); else location.hash = '#/mushaf';
    },
};
let JUZ_PAGES = null;
function juzStartPage(juz) {
    if (!DATA.quran || !DATA.quran.pageJuz) return null;
    if (!JUZ_PAGES) {
        JUZ_PAGES = {};
        DATA.quran.pageJuz.forEach((j, i) => { if (!JUZ_PAGES[j]) JUZ_PAGES[j] = i + 1; });
    }
    return JUZ_PAGES[juz] || null;
}
function juzSurah(juz) {
    const p = juzStartPage(juz);
    if (!p || !DATA.tajweed || !DATA.tajweed[p - 1]) return '';
    return surahName(DATA.tajweed[p - 1][0][0]);
}

/* ---------- views ---------- */
function ramadanTarget(now) {
    const times = prayerTimes(now);
    const imsak = new Date(times.fajr.getTime() - 10 * 60000);
    if (now < imsak) return { label: 'الإمساك', at: imsak };
    if (now < times.maghrib) return { label: 'الإفطار', at: times.maghrib };
    return null;
}

const Views = {
    home(now) {
        const times = prayerTimes(now);
        const next = nextPrayer(now, times);
        const diff = Math.max(0, next.at - now);
        const cd = ar(`${pad2(Math.floor(diff / 3600000))}:${pad2(Math.floor((diff % 3600000) / 60000))}:${pad2(Math.floor((diff % 60000) / 1000))}`);
        const tiles = [
            ['#/wheel', '🎡', 'عجلة الحسنات', 'لفّة كل يوم'],
            ['#/seerah', '📜', 'مسلسل السيرة', 'الحلقة ' + ar(SeriesState.get().unlocked)],
            ['#/ayah', '✨', 'آية اليوم', 'مع التفسير'],
            ['#/challenge', '🎯', 'تحدي اليوم', (() => { const n = Math.max(0, ...Object.keys(CH_GOALS).map((k) => Streaks.alive(k))); return n > 0 ? '🔥 ' + ar(n) + ' ' + dayWord(n) + ' مواظبة' : '٣٠٠ ذكر + صلوات'; })()],
            ['#/secrets', '🤫', 'تحديات الخفاء', 'عمل بينك وبين ربك'],
            ['#/duas', '🤲', 'الأدعية المأثورة', '٣٠ دعاء لكل موقف'],
            ['#/calendar', '🗓️', 'التقويم', 'الهجري والميلادي'],
            ['#/adhkar/morning', '🌅', 'أذكار الصباح', 'من الفجر للعصر'],
            ['#/adhkar/evening', '🌇', 'أذكار المساء', 'من العصر للفجر'],
            ['#/ruqyah', '🛡️', 'الرقية الشرعية', 'آيات وأدعية'],
            ['#/mushaf', '📖', 'المصحف', '٦٠٤ صفحات'],
            ['#/nawawi', '📜', 'الأربعون النووية', 'بالتفصيل'],
            ['#/asma', '☝️', 'أسماء الله', 'الحسنى الـ٩٩'],
            ['#/qibla', '🕋', 'القبلة', 'بوصلة حية'],
            ['#/audio', '🎧', 'السور الصوتية', RECITER],
            ['#/sahaba', '🌟', 'سير الصحابة', '٥ عظماء بسير كاملة'],
            ['#/treasures', '🗝️', 'كنوز الأذكار', 'مجموعتك'],
            ['#/garden', '🌱', 'حديقة الحسنات', 'ازرع وبادر'],
            ['#/ripple', '💫', 'خريطة الأثر', 'سجّل أثرك الطيب'],
            ['#/ramadan', '🌙', 'رمضان', (() => { const hp2 = hijriParts(now); if (hp2.month === 9) return 'إمساك وختمة'; let d2 = new Date(now), dl = 0; while (hijriParts(d2).month !== 9 && dl < 400) { d2.setDate(d2.getDate() + 1); dl++; } return 'باقي ' + ar(dl) + ' يوم'; })()],
        ];
        return `<div class="app">
            <div class="top-banner">ادعوا لعمر بالهداية ${wheelIcon(2)}</div>
            <div class="open-row">
                <span class="open-streak-cap">أيام متتالية بيفتح التطبيق</span>
                <button type="button" class="open-streak" onclick="location.hash='#/garden'" aria-label="أيام فتح التطبيق المتتالية">
                    <span class="open-streak-num">${ar(AppStreak.live())}</span>
                </button>
            </div>
            <div class="hero">
                <img src="icons/kaaba-header.jpg" alt="الكعبة المشرفة ليلًا">
                <div class="hero-overlay">
                    <span class="hero-appname">صدقة يومية</span>
                    <span class="hero-hijri">${esc(hijriFmt.format(now))}</span>
                    <span class="hero-greg">${esc(gregFmt.format(now))}</span>
                    <span class="hero-clock" id="hero-clock" dir="ltr">${esc(clockFmt.format(now))}</span>
                </div>
            </div>
            <div class="countdown-panel">
                <span class="cd-label" id="cd-label">المتبقي حتى صلاة ${esc(next.name)}</span>
                <span class="cd-timer" id="cd-timer" dir="ltr">${cd}</span>
                <span class="cd-at" id="cd-at">الأذان الساعة ${esc(timeFmt.format(next.at))}</span>
            </div>
            <div class="times-list">
                ${PRAYERS.map((p) => `<div class="time-cell${p.name === next.name ? ' is-next' : ''}"><span class="tn">${p.name}</span><span class="tv">${esc(timeFmt.format(times[p.key]))}</span></div>`).join('')}
            </div>
            <div class="salawat-strip">﴿إِنَّ اللَّهَ وَمَلَائِكَتَهُ يُصَلُّونَ عَلَى النَّبِيِّ ۚ يَا أَيُّهَا الَّذِينَ آمَنُوا صَلُّوا عَلَيْهِ وَسَلِّمُوا تَسْلِيمًا﴾<br>اللهم صلِّ وسلم وبارك على نبينا محمد ﷺ</div>
            <div class="tiles">
                ${tiles.map(([h, i, t, s]) => `<button class="tile" onclick="location.hash='${h}'"><span class="ti">${h === '#/wheel' ? wheelMark() : i}</span><span class="tt">${t}</span><span class="ts">${s}</span></button>`).join('')}
            </div>
            <button class="share-card" onclick="ShareApp.go()"><span class="sh-i">📤</span><span class="sh-t">شارك التطبيق مع أصحابك<small>بتبعت لهم لينك فقط، مش ملف</small></span></button>
            ${Views.dlCard()}
            <button class="ver-line" onclick="Updater.force()">الإصدار ${ar(APP_V)} · لو الواجهة مش متحدّثة دوس هنا</button>
            <div class="credit">المواقيت محسوبة على جهازك بطريقة الهيئة المصرية العامة للمساحة لإحداثيات القاهرة.<br>التاريخ الهجري وفق تقويم أم القرى وقد يختلف يومًا عن الإعلان الرسمي.<br>صورة الكعبة: panoramio، رخصة CC BY 3.0، عبر ويكيميديا كومنز.</div>
        </div>` + Player.bar();
    },

    dlCard() {
        const done = AudioLib.doneBytes(), total = TOTAL_AUDIO;
        const pct = Math.min(100, (done / total) * 100);
        if (!AudioLib.consented()) {
            const declined = AudioLib.state.consent === false;
            return `<div class="dl-card" id="dl-card">
                <div class="dl-title"><span>🎧 السور الصوتية للسماع بدون نت</span></div>
                <div class="dl-sub">${declined ? 'التحميل مش شغال. ' : ''}التحميل حوالي ${ar(mb(total))} ميجا ومش هيبدأ غير لما توافق.</div>
                <div class="dl-actions">
                    <button class="mini-btn is-gold" onclick="AudioLib.allow()">⬇ نزّل الآن</button>
                    <button class="mini-btn ${AudioLib.state.wifiOnly !== false ? 'is-gold' : ''}" onclick="AudioLib.toggleWifi()">${AudioLib.state.wifiOnly !== false ? '✓ على الواي فاي فقط' : 'على أي شبكة'}</button>
                </div>
            </div>`;
        }
        if (AudioLib.allDone())
            return `<div class="dl-card" id="dl-card"><div class="dl-title"><span>🎧 السور الصوتية</span><span>✓</span></div><div class="dl-sub">كل السور (${ar(mb(total))} ميجا) محفوظة على جهازك، تعمل بدون نت.</div></div>`;
        return `<div class="dl-card" id="dl-card">
            <div class="dl-title"><span>تحميل السور الصوتية (${ar(mb(done))} / ${ar(mb(total))} ميجا)</span><span>${ar(Math.round(pct))}٪</span></div>
            <div class="dl-bar"><div class="dl-fill" style="width:${pct}%"></div></div>
            <div class="dl-sub">${AudioLib.state.paused ? 'التحميل متوقف مؤقتًا.' : AudioLib.cellularBlocked() ? 'مستني الواي فاي عشان ما ياكلش من باقة النت.' : navigator.onLine ? 'يحمّل في الخلفية تلقائيًا، مرة واحدة بس وبعدها صفر نت.' : 'مفيش نت دلوقتي، هيكمل أول ما النت يرجع.'}</div>
            <div class="dl-actions">
                <button class="mini-btn ${AudioLib.state.paused ? 'is-gold' : ''}" onclick="AudioLib.togglePause()">${AudioLib.state.paused ? '▶ استئناف التحميل' : '⏸ إيقاف مؤقت'}</button>
                <button class="mini-btn ${AudioLib.state.wifiOnly !== false ? 'is-gold' : ''}" onclick="AudioLib.toggleWifi()">${AudioLib.state.wifiOnly !== false ? '✓ واي فاي فقط' : 'أي شبكة'}</button>
                <button class="mini-btn" onclick="location.hash='#/audio'">المكتبة الصوتية</button>
            </div>
        </div>`;
    },

    khatma() {
        if (!DATA.quran || !DATA.tajweed) return Views.loading();
        const hp = hijriParts(new Date());
        const inRamadan = hp.month === 9;
        const today = inRamadan ? Math.min(30, hp.day) : 0;
        const done = Khatma.count();
        const left = 30 - done;
        let status;
        if (!inRamadan) status = 'الختمة بتشتغل في رمضان — الخطة جاهزة، والمتابعة هتعد معاك من أول يوم.';
        else if (done === 30) status = 'خلصت الختمة كلها 🤲 تقبّل الله.';
        else if (done === today) status = 'ماشي في السكة: خلّصت لحد جزء النهارده.';
        else if (done > today) status = `متقدم بـ ${ar(done - today)} ${done - today === 1 ? 'جزء' : 'أجزاء'} عن يوم ${ar(today)}.`;
        else status = `متأخر بـ ${ar(today - done)} ${today - done === 1 ? 'جزء' : 'أجزاء'} عن يوم ${ar(today)} — تقدر تلحق.`;
        const pct = Math.round((done / 30) * 100);
        const cells = [];
        for (let d = 1; d <= 30; d++) {
            const isDone = Khatma.done(d);
            const isToday = inRamadan && d === today;
            const isLate = inRamadan && d < today && !isDone;
            const cls = 'khatma-day' + (isDone ? ' is-done' : '') + (isToday ? ' is-today' : '') + (isLate ? ' is-late' : '');
            cells.push(`<div class="${cls}">
                <button type="button" class="khatma-open" onclick="Khatma.open(${d})" aria-label="افتح الجزء ${ar(d)}">
                    <span class="kd-day">يوم ${ar(d)}</span>
                    <span class="kd-juz">الجزء ${ar(d)}</span>
                    <span class="kd-surah">${esc(juzSurah(d))}</span>
                </button>
                <button type="button" class="khatma-check" onclick="Khatma.toggle(${d})" aria-pressed="${isDone}" aria-label="علّم اليوم ${ar(d)}">${isDone ? '✓ خلص' : 'علّم'}</button>
            </div>`);
        }
        return `<div class="app">${topbar('ختمة رمضان')}<div class="view">
            <div class="panel">
                <h2 class="h2">ختمة رمضان 🌙</h2>
                <p class="note" style="margin-top:0">٣٠ يوم، جزء كل يوم — تخلص القرآن كله آخر الشهر.</p>
                <div class="khatma-stats">
                    <div class="ks"><span class="ksv">${ar(done)}</span><span class="ksl">خلصت</span></div>
                    <div class="ks"><span class="ksv">${ar(left)}</span><span class="ksl">فاضل</span></div>
                    <div class="ks"><span class="ksv">${inRamadan ? ar(today) : '—'}</span><span class="ksl">يوم رمضان</span></div>
                </div>
                <div class="dl-bar"><div class="dl-fill" style="width:${pct}%"></div></div>
                <p class="note">${ar(pct)}٪ من الختمة. ${status}</p>
                <p class="note">اضغط على اليوم يفتح لك المصحف عند أول صفحة في الجزء. و«علّم» بيسجل إنك خلصت.</p>
                <button class="mini-btn" onclick="Khatma.reset()">↺ ابدأ الختمة من الأول</button>
            </div>
            <div class="panel"><div class="khatma-grid">${cells.join('')}</div></div>
        </div></div>`;
    },

    duas() {
        const D = DATA.duas || [];
        const q = (Views._duaQ || '').trim();
        const list = D.filter((d) => !q || d.t.includes(q) || d.x.includes(q));
        return `<div class="app">${topbar('الأدعية المأثورة')}<div class="view"><div class="panel">
            <h2 class="h2">🤲 الأدعية المأثورة</h2>
            <p class="note">${ar(D.length)} دعاء من الكتاب والسنة، لكل موقف دعاء، مع مصدره.</p>
            <input class="dua-search" id="dua-search" type="search" placeholder="ابحث عن موقف أو كلمة…" value="${esc(q)}" oninput="Views._duaQ = this.value; Views.duaFilter()">
            <div id="dua-list">${Views.duaCards(list)}</div>
        </div></div></div>`;
    },
    duaCards(list) {
        return list.map((d, i) => `<div class="dua-card"><div class="dua-n">${ar(DATA.duas.indexOf(d) + 1)}</div><h3 class="dua-t">${esc(d.t)}</h3><p class="dua-x">${esc(d.x)}</p><p class="dua-s">${esc(d.s)}</p></div>`).join('') || '<p class="note">مفيش نتيجة.</p>';
    },
    duaFilter() {
        const q = (Views._duaQ || '').trim();
        const list = (DATA.duas || []).filter((d) => !q || d.t.includes(q) || d.x.includes(q));
        const el = document.getElementById('dua-list'); if (el) el.innerHTML = Views.duaCards(list);
    },

    calendar(now) {
        const { day, month } = hijriParts(now);
        const startDate = new Date(now); startDate.setDate(startDate.getDate() - (day - 1));
        const days = []; const cur = new Date(startDate);
        while (hijriParts(cur).month === month) { days.push(new Date(cur)); cur.setDate(cur.getDate() + 1); }
        const firstWeekdaySat = (startDate.getDay() + 1) % 7;
        return `<div class="app">${topbar('التقويم الهجري')}
            <div class="view"><div class="panel">
                <h2 class="h2">${esc(hijriMonthFmt.format(now))}</h2>
                <div class="salah-cal">
                    ${WEEKDAYS.map((w) => `<span class="salah-cal-wd">${w}</span>`).join('')}
                    ${'<span></span>'.repeat(firstWeekdaySat)}
                    ${days.map((d, i) => {
                        const isToday = d.getDate() === now.getDate() && d.getMonth() === now.getMonth();
                        return `<span class="salah-cal-day${isToday ? ' is-today' : ''}"><span class="salah-cal-hijri">${ar(i + 1)}</span><span class="salah-cal-greg">${ar(d.getDate())}</span></span>`;
                    }).join('')}
                </div>
                <p class="note">الصف العلوي هجري والسفلي ميلادي. التاريخ وفق أم القرى وقد يختلف يومًا عن الإعلان الرسمي.</p>
            </div></div>
        </div>`;
    },

    adhkar(now, kind) {
        const isM = kind === 'morning';
        return `<div class="app">${topbar(isM ? 'أذكار الصباح' : 'أذكار المساء')}
            <div class="view">
                <div class="panel">
                    <p class="note" style="margin-top:0">${isM ? 'تقال من الفجر إلى العصر' : 'تقال من العصر إلى الفجر'} — اضغط على العداد مع كل مرة تذكر فيها.</p>
                    <button class="mini-btn" onclick="DhikrState.reset('${kind}')">↺ إعادة العد من الأول</button>
                </div>
                <div class="panel">${dhikrListHTML(isM ? DATA.adhkar.morning : DATA.adhkar.evening, kind)}</div>
            </div>
        </div>`;
    },

    ruqyah() {
        return `<div class="app">${topbar('الرقية الشرعية')}
            <div class="view"><div class="panel">${dhikrListHTML(DATA.adhkar.ruqyah, 'ruqyah')}</div></div>
        </div>`;
    },

    mushaf(now) {
        const st = MushafState;
        const page = st.page;
        const ayahs = DATA.tajweed[page - 1];
        const segs = [];
        for (const a of ayahs) {
            const last = segs[segs.length - 1];
            if (last && last.surah === a[0]) last.ayahs.push(a); else segs.push({ surah: a[0], ayahs: [a] });
        }
        const bookmark = st.bookmark;
        return `<div class="app">${topbar('المصحف الشريف')}
            <div class="view"><div class="panel salah-mushaf">
                <div class="salah-mushaf-bar">
                    <span class="salah-mushaf-meta">صفحة ${ar(page)} من ${ar(604)} · الجزء ${ar(DATA.quran.pageJuz[page - 1])}</span>
                    <button type="button" class="salah-mini-btn is-gold" onclick="MushafState.mark()">🔖 ضع علامة هنا</button>
                </div>
                ${bookmark && bookmark !== page ? `<button type="button" class="salah-bookmark-chip" onclick="MushafState.go(${bookmark})">علامتك على صفحة ${ar(bookmark)} — اضغط للمتابعة منها</button>` : ''}
                <div class="salah-mushaf-page mushaf-paper">
                    ${segs.map((seg) => `<div>
                        ${seg.ayahs[0][1] === 1 ? `<div class="salah-surah-head"><span class="salah-surah-name">${esc(surahName(seg.surah))}</span>${seg.surah !== 1 && seg.surah !== 9 ? '<span class="salah-basmala">بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيمِ</span>' : ''}</div>` : ''}
                        <p class="salah-quran-text">${seg.ayahs.map((a) => `<span>${a[2]} <span class="salah-ayah-num">﴿${ar(a[1])}﴾</span> </span>`).join('')}</p>
                    </div>`).join('')}
                </div>
                <div class="salah-mushaf-nav">
                    <button type="button" class="salah-mini-btn" ${page <= 1 ? 'disabled' : ''} onclick="MushafState.go(${page - 1})">السابقة</button>
                    <div class="salah-goto" dir="ltr">
                        <input type="number" inputmode="numeric" min="1" max="604" id="goto-page" placeholder="رقم الصفحة" aria-label="رقم الصفحة">
                        <button type="button" class="salah-mini-btn" onclick="MushafState.goInput()">اذهب</button>
                    </div>
                    <button type="button" class="salah-mini-btn" ${page >= 604 ? 'disabled' : ''} onclick="MushafState.go(${page + 1})">التالية</button>
                </div>
                <p class="note">النص بالرسم العثماني بترقيم صفحات المصحف المدني. العلامة محفوظة على جهازك.</p>
            </div></div>
        </div>`;
    },

    ayahDay(now) {
        const all = DATA.quran.pages.flat();
        const start = new Date(now.getFullYear(), 0, 0);
        const dayOfYear = Math.floor((now - start) / 86400000);
        const a = all[(dayOfYear * 13) % all.length];
        const tafsir = DATA.tafsir[a[0] + ':' + a[1]] || '';
        return `<div class="app">${topbar('آية اليوم')}
            <div class="view">
                <div class="panel salah-ayah-day">
                    <p class="salah-quran-text" style="font-size:1.3rem">﴿${a[2]}﴾</p>
                    <p class="note">${esc(surahName(a[0]))} — الآية ${ar(a[1])}</p>
                </div>
                <div class="panel"><div class="tafsir-box"><h3>التفسير الميسّر</h3><p>${esc(tafsir)}</p></div></div>
            </div>
        </div>`;
    },

    nawawi() {
        return `<div class="app">${topbar('الأربعون النووية')}
            <div class="view"><div class="panel"><div class="salah-hadith-list">
                ${DATA.nawawi.map((h) => `<details class="salah-hadith">
                    <summary><span class="salah-hadith-n">الحديث ${ar(h.n)}</span><span class="salah-hadith-title">${esc(h.title)}</span></summary>
                    <p class="salah-hadith-text">${esc(h.text)}</p>
                    <p class="salah-hadith-sharh"><strong>الشرح المبسط: </strong>${esc(h.sharh)}</p>
                </details>`).join('')}
            </div></div></div>
        </div>`;
    },

    asma() {
        return `<div class="app">${topbar('أسماء الله الحسنى')}
            <div class="view"><div class="panel"><div class="salah-asma-grid">
                ${DATA.asma.map((a) => `<div class="salah-asma-card"><span class="salah-asma-name">${esc(a.name)}</span><span class="salah-asma-meaning">${esc(a.meaning)}</span></div>`).join('')}
            </div></div></div>
        </div>`;
    },

    challenge(now) {
        const key = DayKey.today();
        let ch = store.get('hasanat.challenge.v1', null);
        if (!ch || ch.day !== key) ch = { day: key, istighfar: 0, tasbih: 0, tahlil: 0, salawat: 0 };
        const items = [
            ['istighfar', 'أستغفر الله العظيم', 100], ['tasbih', 'سبحان الله وبحمده', 100],
            ['tahlil', 'لا إله إلا الله', 100], ['salawat', 'اللهم صلِّ وسلم وبارك على نبينا محمد', 0],
        ];
        const doneAll = ch.istighfar >= 100 && ch.tasbih >= 100 && ch.tahlil >= 100;
        const badge = (k) => {
            const n = Streaks.alive(k);
            if (n > 0) return `<span class="salah-ch-streak">🔥 مواظبة ${ar(n)} ${dayWord(n)}</span>`;
            const b = Streaks.best(k);
            if (b > 0) return `<span class="salah-ch-streak is-cold">أفضل مواظبة: ${ar(b)} ${dayWord(b)}</span>`;
            return '<span class="salah-ch-streak is-cold">ابدأ مواظبتك النهارده</span>';
        };
        const recovered = Object.keys(CH_GOALS).some((k) => Streaks.recovered(k) > 0);
        const legacy = DayStreak.get().streak || 0;   // the old app-wide counter, kept as its own number
        return `<div class="app">${topbar('تحدي اليوم')}
            <div class="view"><div class="panel">
                <div class="salah-panel-head">
                    <h2 class="h2" style="margin:0">تحدي اليوم</h2>
                </div>
                ${doneAll ? '<p class="salah-done-all">ما شاء الله، كملت تحدي النهارده. تقبّل الله منك 🌙</p>' : ''}
                <div class="salah-challenge-grid">
                    ${items.map(([k, label, target]) => {
                        const count = ch[k] || 0;
                        const hit = target > 0 && count >= target;
                        const pct = target > 0 ? Math.min(100, (count / target) * 100) : 0;
                        return `<button type="button" ${hit ? 'disabled' : ''} class="salah-challenge-card${hit ? ' is-done' : ''}" onclick="Challenge.bump('${k}')">
                            ${badge(k)}
                            <span class="salah-challenge-label">${label}</span>
                            <span class="salah-challenge-count" dir="ltr">${target > 0 ? `${ar(Math.min(count, target))} / ${ar(target)}` : ar(count)}</span>
                            ${target > 0 ? `<span class="salah-progress"><span class="salah-progress-fill" style="width:${pct}%"></span></span>` : '<span class="salah-challenge-open">قدر المستطاع</span>'}
                            ${hit ? '<span class="salah-challenge-check">✓</span>' : ''}
                        </button>`;
                    }).join('')}
                </div>
                ${legacy > 0 ? `<p class="note salah-legacy">📜 مواظبة السجل القديم: ${ar(legacy)} ${dayWord(legacy)}، محفوظة زي ما هي.</p>` : ''}
                ${recovered ? '<p class="note salah-recover">🔁 رجّعنا مواظبتك من سجل التحدي المحفوظ على الجهاز.</p>' : ''}
                <p class="note">كل تحدي ليه عداد مواظبة فوقه، بيزيد يوم كل يوم بتكمّله فيه، ومحفوظ على الجهاز اللي بتفتح منه التطبيق.</p>
            </div></div>
        </div>`;
    },

    qibla() {
        return `<div class="app">${topbar('بوصلة القبلة')}
            <div class="view"><div class="panel">
                <div id="qibla-body">
                    <p class="note">اتجاه القبلة من القاهرة: نحو ${ar(Math.round(QIBLA_BEARING))}° من الشمال (جنوب شرق تقريبًا). لتشغيل البوصلة الحية اضغط الزر واسمح بالوصول لحساس الاتجاه.</p>
                    <button class="mini-btn is-gold" onclick="Qibla.enable()">شغّل البوصلة</button>
                </div>
            </div></div>
        </div>`;
    },

    audio() {
        return `<div class="app">${topbar('السور الصوتية')}
            <div class="view">
                ${Views.dlCard()}
                <div class="panel">
                    <p class="note" style="margin-top:0">بصوت ${esc(RECITER)} (مرتل). التحميل مرة واحدة بس، وبعدها الاستماع بدون نت نهائيًا.</p>
                    ${AUDIO_SURAHS.map((s) => {
                        const fin = AudioLib.state.finished[s.n];
                        const parts = AudioLib.state.parts[s.n] || [];
                        const pBytes = parts.reduce((a, b) => a + b, 0);
                        const isCur = Player.current === s.n;
                        return `<div class="surah-row">
                            <span class="surah-num">${ar(s.n)}</span>
                            <div class="surah-info">
                                <div class="surah-name">${esc(surahName(s.n))}</div>
                                <div class="surah-meta">${ar(s.ayahs)} آية · ${ar(mb(s.bytes))} ميجا${!fin && pBytes > 0 ? ` · نزل ${ar(Math.round((pBytes / s.bytes) * 100))}٪` : ''}</div>
                            </div>
                            <span class="surah-state">${fin ? '✓ محفوظة' : ''}</span>
                            <div class="surah-btns">
                                ${fin ? `<button class="icon-btn" onclick="Player.play(${s.n})" aria-label="تشغيل">${isCur && !Player.audio.paused ? '🔊' : '▶'}</button>` : `<button class="icon-btn" onclick="AudioLib.downloadOne(${s.n})" aria-label="تحميل الآن">⬇</button>`}
                            </div>
                        </div>`;
                    }).join('')}
                </div>
            </div>
        </div>` + Player.bar();
    },

    loading() {
        return `<div class="app">${topbar('...')}<div class="view"><div class="panel"><p class="note">⏳ بيحمّل المحتوى أول مرة بس، وبعدها أوفلاين للأبد…</p></div></div></div>`;
    },

    mood() {
        return `<div class="app mood-screen"><div class="view"><div class="panel mood-panel">
            <div class="mood-orn">﴾ ۞ ﴿</div>
            <h1 class="mood-q">قلبك حاسس بإيه دلوقتي؟</h1>
            <p class="note">اختار حالتك، وهنجهزلك روشتة إيمانية على قدها</p>
            <div class="mood-grid">
                ${DATA.moods.map((m) => `<button class="mood-card" style="--mh:${m.hue}" onclick="MoodState.pick('${m.key}')"><span class="mi">${moodIcon(m.key)}</span><span class="mt">${esc(m.label)}</span></button>`).join('')}
            </div>
            <button class="mini-btn" onclick="location.hash='#/'">تخطي، كمل للتطبيق</button>
        </div></div></div>`;
    },

    rx(key) {
        const m = DATA.moods.find((x) => x.key === key) || DATA.moods[0];
        const card = MoodCards.current(m.key);
        const title = `آية للحالة: ${m.label}`;
        return `<div class="app mood-${esc(m.key)}">${topbar('روشتة إيمانية')}<div class="view"><div class="panel mood-reading" style="border-color:${m.hue}">
            <h2 class="h2 mood-reading-title">${moodIcon(m.key)}<span>لما يكون قلبك ${esc(m.label)}</span></h2>
            <section class="mood-recommendation" aria-live="polite" aria-atomic="true">
                <h3 class="mood-section-title">${esc(title)}</h3>
                <p class="fadl-text mood-verse" style="border-color:${m.hue}">﴿${esc(card.text)}﴾</p>
                <p class="fadl-src">سورة ${esc(card.surah)} · الآية ${ar(card.ref.split(':')[1])}</p>
                <h3 class="mood-section-title">المعنى ببساطة</h3>
                <p class="rx-tafsir">${esc(card.meaning)}</p>
                <h3 class="mood-section-title">دعاء مناسب للحالة</h3>
                <p class="fadl-text mood-dua">${esc(card.dua)}</p>
                <p class="note" style="margin:0 0 .65rem">دعاء بصياغة عامة، مش حديث منقول.</p>
            </section>
            <button class="mini-btn is-gold mood-next" onclick="MoodCards.advance('${m.key}'); document.querySelector('.mood-next')?.focus()">آية ودعاء تانيين</button>
            <div class="rx-audio mood-audio">
                <strong>دقيقتين هدوء</strong>
                <p class="note">${esc(MoodQuiet.label(m.key))} · من غير موسيقى أو تنزيل، ويشتغل من غير نت.</p>
                <button class="mini-btn" onclick="MoodQuiet.play('${m.key}')">شغّل الصوت الهادي</button>
                <p class="note" id="mood-audio-status" role="status"></p>
            </div>
            <button class="mini-btn" onclick="location.hash='#/mood'">اختار إحساس تاني</button>
            <button class="mini-btn" onclick="location.hash='#/'" style="margin-top:10px">كمل للتطبيق</button>
        </div></div></div>` + Player.bar();
    },

    seerah() {
        const s = SeriesState.get(), done = SeerahState.get(), T = DATA.seerah.titles;
        return `<div class="app">${topbar('مسلسل السيرة')}<div class="view"><div class="panel">
            <h2 class="h2">مسلسل السيرة 📜</h2>
            <p class="note">أنت الآن في الحلقة ${ar(s.unlocked)} من ${ar(T.length)}. كل حلقة جديدة بتتفتح بذكر بتقوله وبتضغط «قلتها».</p>
            <button class="mini-btn is-gold" onclick="location.hash='#/seerah/${s.unlocked}'" style="margin:6px 0 10px">▶ كمّل من الحلقة ${ar(s.unlocked)}</button>
            <div class="day-grid" style="grid-template-columns:repeat(4,1fr)">
                ${T.map((t, i) => {
                    const n = i + 1, open = n <= s.unlocked;
                    return `<button class="day-cell${done[n] ? ' is-done' : ''}${open ? '' : ' is-soon'}" onclick="location.hash='#/seerah/${n}'">
                        <span class="dc-n">${open ? ar(n) : '🔒'}</span><span class="dc-t2">${esc(t)}</span>
                    </button>`;
                }).join('')}
            </div>
        </div></div></div>`;
    },

    seriesGate(n) {
        const s = SeriesState.get(), g = SeriesState.gate(n), t = DATA.seerah.titles[n - 1];
        const head = `<h2 class="h2">🔒 الحلقة ${ar(n)}: ${esc(t)}</h2>`;
        if (n > s.unlocked + 1) return `<div class="app">${topbar('مسلسل السيرة')}<div class="view"><div class="panel">${head}
            <p class="note">الحلقة دي لسه مقفولة. افتح الحلقة ${ar(s.unlocked + 1)} الأول.</p>
            <button class="mini-btn is-gold" onclick="location.hash='#/seerah/${s.unlocked}'">كمّل من الحلقة ${ar(s.unlocked)}</button></div></div></div>`;
        if (g.type === 'dua') return `<div class="app">${topbar('مسلسل السيرة')}<div class="view"><div class="panel">${head}
            <p class="note">الحلقة ${ar(n)} بتتفتح بدعوة من القلب.</p>
            <div class="series-gate"><div class="sg-text">ادعي لعمر بصدق 🤲</div><p class="note">ادعي له بالهداية والخير بقلبك، وبعدين اضغط.</p></div>
            <button class="mini-btn is-gold series-go" onclick="Series.doOpen(${n})">دعوت</button></div></div></div>`;
        const left = g.need - s.count;
        return `<div class="app">${topbar('مسلسل السيرة')}<div class="view"><div class="panel">${head}
            <p class="note">قول «${esc(g.text)}» ${ar(g.need)} مرة (${esc(g.name)}). اضغط الزرار مع كل مرة.</p>
            <button class="series-tap" id="series-tap" onclick="Series.tap(${n})"><span id="series-left">${ar(s.count)} / ${ar(g.need)}</span><small>${esc(g.text)}</small></button>
            <button class="mini-btn is-gold series-go" id="series-go" onclick="Series.doOpen(${n})" ${left > 0 ? 'disabled' : ''}>قلتها</button></div></div></div>`;
    },

    seerahPart(n) {
        const s = SeriesState.get();
        if (n < 1 || n > DATA.seerah.titles.length) return Views.seerah();
        if (n > s.unlocked) return Views.seriesGate(n);
        const t = DATA.seerah.titles[n - 1], x = DATA.seerah.parts[String(n)];
        if (!x) return Views.seerah();
        SeerahState.mark(n);
        const nextBtn = n < DATA.seerah.titles.length ? (n < s.unlocked ? `<button class="mini-btn" onclick="location.hash='#/seerah/${n + 1}'">التالي ›</button>` : `<button class="mini-btn is-gold" onclick="location.hash='#/seerah/${n + 1}'">الحلقة ${ar(n + 1)} 🔒</button>`) : '<span></span>';
        return `<div class="app">${topbar('مسلسل السيرة')}<div class="view"><div class="panel">
            <div class="day-nav">
                ${n > 1 ? `<button class="mini-btn" onclick="location.hash='#/seerah/${n - 1}'">‹ السابق</button>` : '<span></span>'}
                <span class="day-nav-t">الحلقة ${ar(n)} من ${ar(DATA.seerah.titles.length)}</span>
                ${nextBtn}
            </div>
            <h2 class="h2">${esc(t)}</h2>
            <div class="reader">${x.split('\n\n').map((p) => `<p>${esc(p)}</p>`).join('')}</div>
        </div></div></div>`;
    },

    sahabaPart(key, n) {
        const c = DATA.sahaba.companions.find((x) => x.key === key);
        if (!c) return Views.sahaba();
        const s = c.sections[n - 1];
        if (!s || !s.x) return Views.sahaba(key);
        const prevOk = n > 1 && c.sections[n - 2] && c.sections[n - 2].x;
        const nextOk = n < c.sections.length && c.sections[n] && c.sections[n].x;
        return `<div class="app">${topbar(c.name)}<div class="view"><div class="panel">
            <div class="day-nav">
                ${prevOk ? `<button class="mini-btn" onclick="location.hash='#/sahaba/${c.key}/${n - 1}'">‹ السابق</button>` : '<span></span>'}
                <span class="day-nav-t">القسم ${ar(n)} من ${ar(c.sections.length)}</span>
                ${nextOk ? `<button class="mini-btn" onclick="location.hash='#/sahaba/${c.key}/${n + 1}'">التالي ›</button>` : '<span></span>'}
            </div>
            <h2 class="h2">${esc(s.t)}</h2>
            <div class="reader">${s.x.split('\n\n').map((p) => `<p>${esc(p)}</p>`).join('')}</div>
            <button class="mini-btn" onclick="location.hash='#/sahaba/${c.key}'" style="margin-top:12px">‹ كل أقسام ${esc(c.name)}</button>
        </div></div></div>`;
    },


    sahaba(key) {
        if (key) {
            const c = DATA.sahaba.companions.find((x) => x.key === key);
            if (!c) return Views.sahaba();
            return `<div class="app">${topbar(c.name)}<div class="view"><div class="panel">
                <h2 class="h2">${esc(c.name)} رضي الله عنه</h2>
                <p class="note">${esc(c.sub)}</p>
                <div class="deed-list">
                    ${c.sections.map((s, i) => s.x
                        ? `<button class="deed" onclick="location.hash='#/sahaba/${c.key}/${i + 1}'"><span class="deed-check" style="border-radius:8px">${ar(i + 1)}</span><span class="deed-t">${esc(s.t)}</span></button>`
                        : `<div class="deed is-soon"><span class="deed-check" style="border-radius:8px">${ar(i + 1)}</span><span class="deed-t">${esc(s.t)} · <em>يُضاف قريبًا</em></span></div>`).join('')}
                </div>
            </div></div></div>`;
        }
        return `<div class="app">${topbar('سير الصحابة')}<div class="view"><div class="panel">
            <h2 class="h2">سير خمسة من أعظم الصحابة</h2>
            <p class="note">كل سيرة مقسمة عشرة أجزاء بالتواريخ، من الميلاد إلى الوفاة.</p>
            <div class="folder-grid" style="grid-template-columns:1fr 1fr">
                ${DATA.sahaba.companions.map((c) => `<button class="folder-card" onclick="location.hash='#/sahaba/${c.key}'"><span class="fi">🌟</span><span class="ft">${esc(c.name)}</span><span class="fs">${esc(c.sub)}</span></button>`).join('')}
            </div>
        </div></div></div>`;
    },

    garden() {
        const ch = store.get('hasanat.challenge.v1', {});
        const st = store.get('hasanat.streak.v1', { streak: 0 });
        const g = GardenState.get();
        const today = GardenState.wateredToday();
        const open = AppStreak.live();      // the garden grows on days the app was opened
        const floor = st.streak || 0;       // the old overall counter stays a floor: nothing already grown re-locks
        const grown = Math.max(open, floor);
        const plants = DATA.garden.map((f, i) => {
            const unlocked = grown >= f.days;
            const wilt = !today && g.lastWater && g.lastWater !== GardenState.dayKey();
            return `<button class="plant${unlocked ? ' is-flower' : ' is-bud'}${wilt ? ' is-wilt' : ''}" ${unlocked ? `onclick="GardenState.story(${i})"` : ''}>
                <span class="plant-ic">${unlocked ? '🌸' : wilt ? '🥀' : '🌱'}</span>
                <span class="plant-n">${unlocked ? esc(f.n) : 'بعد ' + ar(f.days) + ' يوم مواظبة'}</span>
            </button>`;
        }).join('');
        return `<div class="app">${topbar('حديقة الحسنات')}<div class="view"><div class="panel">
            <h2 class="h2">حديقتك 🌱</h2>
            <p class="note">${today ? 'اتسقت النهارده، تقبّل الله 💧' : 'كمّل وردك النهارده (التحدي أو الأذكار) عشان تسقي نباتاتك'} — مواظبتك: ${ar(open)} ${open <= 10 ? 'أيام' : 'يوم'} متتالية في فتح التطبيق</p>
            <div class="garden-grid">${plants}</div>
            <p class="note" style="margin-top:10px">كل وردة بتتفتح بالمواظبة وليها حكاية من سير الصحابة، دوس عليها لما تتفتح.</p>
        </div></div></div>`;
    },

    secrets() {
        const s = SecretState.today();
        const done = SecretState.doneToday();
        return `<div class="app">${topbar('تحديات الخفاء')}<div class="view"><div class="panel">
            <h2 class="h2">🤫 عمل بينك وبين ربك</h2>
            <p class="note">كارت واحد كل يوم، مفيهوش نقط ولا ترتيب، بس علامة صح بينك وبين نفسك. «من ستر مسلمًا ستره الله».</p>
            <div class="secret-card${s.opened ? ' is-open' : ''}" onclick="SecretState.open()">
                ${s.opened ? `<p class="secret-text">${esc(s.text)}</p>` : '<span class="secret-lock">🔒<br>دوس تفتح تحدي النهارده</span>'}
            </div>
            ${s.opened && !done ? `<button class="mini-btn is-gold" onclick="SecretState.check()">✓ عملتها، والله شاهد</button>` : ''}
            ${done ? '<p class="note">✓ اتعملت في الخفاء، تقبّل الله</p>' : ''}
        </div></div></div>`;
    },

    ripple(now) {
        const deeds = RippleState.get();
        return `<div class="app">${topbar('خريطة الأثر')}<div class="view"><div class="panel">
            <h2 class="h2">💫 أثرك الطيب</h2>
            <p class="note">كل عمل صالح نقطة نور. سجّل عملك وشوف أثرك يكبر على صفحة السماء دي.</p>
            <div class="ripple-sky" id="ripple-sky">
                <span class="ripple-kaaba">🕋</span>
                ${deeds.slice(-30).map((d, i) => `<span class="ripple-dot" style="left:${(d.x || 50)}%;top:${(d.y || 50)}%" title="${esc(d.kind)}"></span>`).join('')}
            </div>
            <div class="ripple-btns">
                ${['صدقة', 'ذكر', 'جبر خاطر', 'دعاء', 'بر', 'أخرى'].map((k) => `<button class="mini-btn" onclick="RippleState.add('${k}')">${k}</button>`).join('')}
            </div>
            <p class="note">مجموع أعمالك المسجلة هنا: ${ar(deeds.length)} — محفوظة على جهازك فقط.</p>
        </div></div></div>`;
    },

    fadl(now) {
        const hp = hijriParts(now);
        const st = FadlState.get();
        let doneAll = 0, totalAll = 0;
        const cells = DATA.ramadan.map((d, i) => {
            const day = i + 1;
            const done = (st.days[day] || []).filter(Boolean).length;
            doneAll += done; totalAll += d.d.length;
            const full = done === d.d.length;
            return `<button class="day-cell${full ? ' is-done' : ''}${done && !full ? ' is-part' : ''}" onclick="location.hash='#/fadl/${day}'">
                <span class="dc-n">${ar(day)}</span>
                <span class="dc-p">${ar(done)}/${ar(d.d.length)}</span>
            </button>`;
        }).join('');
        const pct = Math.round((doneAll / totalAll) * 100) || 0;
        const curDay = hp.month === 9 ? Math.min(hp.day, 30) : null;
        return `<div class="app">${topbar('فضل رمضان')}<div class="view"><div class="panel">
            <h2 class="h2">رحلة الثلاثين يوم 🌙</h2>
            <p class="note">كل يوم: آية أو حديث عن فضل رمضان، ومعاه إنجازات دينية تعلّم عليها ✓ أول ما تعملها.${curDay ? ` النهارده يوم ${ar(curDay)} من رمضان.` : ' ابدأ من دلوقتي، والتقدم بيتحفظ على جهازك.'}</p>
            <div class="dl-bar"><div class="dl-fill" style="width:${pct}%"></div></div>
            <p class="note">إنجازك الكلي: ${ar(doneAll)} من ${ar(totalAll)} (${ar(pct)}٪)</p>
            <div class="day-grid">${cells}</div>
        </div></div></div>`;
    },

    fadlDay(day) {
        day = Math.min(30, Math.max(1, day));
        const d = DATA.ramadan[day - 1];
        const st = FadlState.get();
        const marks = st.days[day] || [];
        const done = marks.filter(Boolean).length;
        const pct = Math.round((done / d.d.length) * 100) || 0;
        return `<div class="app">${topbar('فضل رمضان')}<div class="view"><div class="panel">
            <div class="day-nav">
                ${day > 1 ? `<button class="mini-btn" onclick="location.hash='#/fadl/${day - 1}'">‹ اليوم السابق</button>` : '<span></span>'}
                <span class="day-nav-t">اليوم ${ar(day)} من ${ar(30)}</span>
                ${day < 30 ? `<button class="mini-btn" onclick="location.hash='#/fadl/${day + 1}'">اليوم التالي ›</button>` : '<span></span>'}
            </div>
            <h2 class="h2">${esc(d.t)}</h2>
            <p class="fadl-text">${esc(d.x)}</p>
            <p class="fadl-src">${esc(d.s)}</p>
            <h2 class="h2" style="margin-top:16px">إنجازات اليوم</h2>
            <div class="dl-bar"><div class="dl-fill" style="width:${pct}%"></div></div>
            <p class="note">${done === d.d.length ? 'يومك كامل، تقبّل الله منك ✨' : `خلّصت ${ar(done)} من ${ar(d.d.length)}`}</p>
            <div class="deed-list">
                ${d.d.map((x, i) => `<button class="deed${marks[i] ? ' is-done' : ''}" onclick="FadlState.toggle(${day},${i})">
                    <span class="deed-check">${marks[i] ? '✓' : ''}</span><span class="deed-t">${esc(x)}</span>
                </button>`).join('')}
            </div>
        </div></div></div>`;
    },

    nasheed() {
        return `<div class="app">${topbar('أناشيد رمضان')}<div class="view"><div class="panel">
            <h2 class="h2">أناشيد رمضان 🎵</h2>
            <p class="note">تنزل مرة واحدة على جهازك وبعدها تشتغل بدون نت. أناشيد مرخّصة مجانًا من Pixabay (بدون حقوق ملكية) — الأغاني القديمة المشهورة حقوقها محفوظة لأصحابها فمش ينفع نستضيفها.</p>
            <div class="audio-list">
                ${NASHEEDS.map((s) => {
                    const done = !!NasheedLib.state.done[s.n];
                    return `<div class="audio-row">
                        <div class="audio-info"><span class="audio-name">${esc(s.title)}</span><span class="audio-meta">${esc(s.note)}${done ? ' · محفوظ ✓' : ''}</span></div>
                        ${done ? `<button class="icon-btn" onclick="Player.playFile('${nasheedFile(s.n)}','${esc(s.title)}','نشيد رمضاني')" aria-label="تشغيل">▶</button>` : `<button class="icon-btn" onclick="NasheedLib.downloadOne(${s.n})" aria-label="تحميل">⬇</button>`}
                    </div>`;
                }).join('')}
            </div>
        </div></div></div>` + Player.bar();
    },

    ramadan(now) {
        const hp = hijriParts(now);
        const times = prayerTimes(now);
        let body;
        if (hp.month === 9) {
            const imsak = new Date(times.fajr.getTime() - 10 * 60000);
            const target = ramadanTarget(now);
            const cdTxt = target ? (() => { const d = Math.max(0, target.at - now); return ar(`${pad2(Math.floor(d / 3600000))}:${pad2(Math.floor((d % 3600000) / 60000))}:${pad2(Math.floor((d % 60000) / 1000))}`); })() : null;
            const kh = store.get('hasanat.khatma.v1', { year: hp.year, page: 0 });
            if (kh.year !== hp.year) { kh.year = hp.year; kh.page = 0; }
            const pct = Math.min(100, (kh.page / 604) * 100);
            body = `<div class="panel">
                <h2 class="h2">رمضان كريم 🌙 — ${ar(hp.day)} رمضان</h2>
                <div class="ram-grid">
                    <div class="ram-card"><span class="rt">الإمساك</span><span class="rv">${esc(timeFmt.format(imsak))}</span></div>
                    <div class="ram-card"><span class="rt">الإفطار</span><span class="rv">${esc(timeFmt.format(times.maghrib))}</span></div>
                </div>
                ${target ? `<div class="countdown-panel"><span class="cd-label">المتبقي حتى ${target.label}</span><span class="cd-timer" id="cd-timer" dir="ltr">${cdTxt}</span></div>` : '<p class="note">تقبّل الله صيامكم 🌙</p>'}
                <h2 class="h2" style="margin-top:16px">ختمة الشهر</h2>
                <div class="dl-bar"><div class="dl-fill" style="width:${pct}%"></div></div>
                <p class="note">وصلت لصفحة ${ar(kh.page)} من ${ar(604)} (${ar(Math.round(pct))}٪) — الورد اليومي حوالي ${ar(20)} صفحة.</p>
                <div class="khatma-input">
                    <input type="number" inputmode="numeric" min="1" max="604" id="khatma-page" placeholder="وصلت لصفحة كام؟">
                    <button class="mini-btn is-gold" onclick="Ramadan.setPage()">حفظ</button>
                </div>
            <div class="folder-grid">
                <button class="folder-card" onclick="location.hash='#/fadl'"><span class="fi">📿</span><span class="ft">فضل رمضان</span><span class="fs">٣٠ يوم آيات وأحاديث وإنجازات</span></button>
                <button class="folder-card" onclick="location.hash='#/khatma'"><span class="fi">📖</span><span class="ft">ختمة رمضان</span><span class="fs">٣٠ يوم · جزء كل يوم</span></button>
            </div>
            </div>`;
        } else {
            let d = new Date(now), daysLeft = 0;
            while (hijriParts(d).month !== 9 && daysLeft < 400) { d.setDate(d.getDate() + 1); daysLeft++; }
            body = `<div class="panel">
                <h2 class="h2">وضع رمضان 🌙</h2>
                <div class="countdown-panel"><span class="cd-label">باقي على رمضان ${ar(hp.year)}هـ</span><span class="cd-timer">${ar(daysLeft)} ${daysLeft <= 10 ? 'أيام' : 'يومًا'}</span></div>
                <p class="note">أول ليلة من رمضان هيتفعّل الوضع تلقائيًا: عدّاد الإمساك والإفطار ومتابعة ختمة الشهر (٢٠ صفحة يوميًا).</p>
            <div class="folder-grid">
                <button class="folder-card" onclick="location.hash='#/fadl'"><span class="fi">📿</span><span class="ft">فضل رمضان</span><span class="fs">٣٠ يوم آيات وأحاديث وإنجازات</span></button>
                <button class="folder-card" onclick="location.hash='#/khatma'"><span class="fi">📖</span><span class="ft">ختمة رمضان</span><span class="fs">٣٠ يوم · جزء كل يوم</span></button>
            </div>
            </div>`;
        }
        return `<div class="app">${topbar('رمضان')}<div class="view">${body}</div></div>`;
    },
};

const Ramadan = {
    setPage() {
        const v = parseInt(($('#khatma-page') || {}).value, 10);
        if (!v || v < 1 || v > 604) return;
        const hp = hijriParts(new Date());
        store.set('hasanat.khatma.v1', { year: hp.year, page: v });
        render();
    },
};
window.Ramadan = Ramadan;
const FadlState = {
    get() {
        const hp = hijriParts(new Date());
        let st = store.get('hasanat.fadl.v1', null);
        if (!st || st.year !== hp.year) st = { year: hp.year, days: {} };
        return st;
    },
    toggle(day, i) {
        const st = this.get();
        st.days[day] = st.days[day] || [];
        st.days[day][i] = !st.days[day][i];
        store.set('hasanat.fadl.v1', st);
        render();
    },
};
window.FadlState = FadlState;
/* Quran text from the app's verified Uthmani corpus, compared against Quran.com by verse key.
   Short explanations checked against al-Tafsir al-Muyassar; duas below are original general duas. */
const MOOD_CARDS = {"distracted":[{"ref":"13:28","surah":"الرعد","text":"ٱلَّذِينَ ءَامَنُوا۟ وَتَطْمَئِنُّ قُلُوبُهُم بِذِكْرِ ٱللَّهِ ۗ أَلَا بِذِكْرِ ٱللَّهِ تَطْمَئِنُّ ٱلْقُلُوبُ","meaning":"ربنا يبيّن إن قلوب المؤمنين بتلاقي السكينة في ذكره. لما ذهنك يتشتت، ممكن ترجع لذكر بسيط وتاخد وقتك فيه.","dua":"اللهم اجمع قلبي على ذكرك، واهدني لما ينفعني، وارزقني سكينة في يومي."},{"ref":"20:114","surah":"طه","text":"فَتَعَٰلَى ٱللَّهُ ٱلْمَلِكُ ٱلْحَقُّ ۗ وَلَا تَعْجَلْ بِٱلْقُرْءَانِ مِن قَبْلِ أَن يُقْضَىٰٓ إِلَيْكَ وَحْيُهُۥ ۖ وَقُل رَّبِّ زِدْنِى عِلْمًۭا","meaning":"ربنا نهى نبيّه ﷺ عن الاستعجال في تلقّي الوحي، وأمره يسأله زيادة العلم. خُد من الآية معنى التمهّل، واطلب من ربنا يعلّمك اللي ينفعك.","dua":"يا رب ارزقني فهمًا نافعًا وصبرًا على التعلّم، وبارك لي في اللي بتعلّمه."},{"ref":"73:8","surah":"المزمل","text":"وَٱذْكُرِ ٱسْمَ رَبِّكَ وَتَبَتَّلْ إِلَيْهِ تَبْتِيلًۭا","meaning":"ربنا يأمر نبيّه ﷺ بذكر اسمه والإقبال عليه بإخلاص في العبادة. وسط الزحمة، جرّب تخصّص لحظة للذكر من غير ما تعمل حاجة تانية معاها.","dua":"اللهم أعنّي أخلص لك في عبادتي، وأقبل عليك بقلب حاضر."},{"ref":"23:2","surah":"المؤمنون","text":"ٱلَّذِينَ هُمْ فِى صَلَاتِهِمْ خَٰشِعُونَ","meaning":"من صفات المؤمنين المفلحين الخشوع في الصلاة: القلب يحضر والجوارح تسكن. لو سرحت، ارجع للِّي بتقوله بهدوء.","dua":"يا رب ارزقني خشوعًا في صلاتي، وردّ قلبي إليك كل ما يسرح."},{"ref":"7:204","surah":"الأعراف","text":"وَإِذَا قُرِئَ ٱلْقُرْءَانُ فَٱسْتَمِعُوا۟ لَهُۥ وَأَنصِتُوا۟ لَعَلَّكُمْ تُرْحَمُونَ","meaning":"الآية بتأمر بالاستماع والإنصات لما القرآن يتقري، رجاء رحمة ربنا. ممكن تخلي لنفسك دقيقة تسمع فيها من غير مشتتات.","dua":"اللهم ارزقني حسن الاستماع لكلامك، وافتح لي باب فهمه والعمل بيه."}],"anxious":[{"ref":"65:3","surah":"الطلاق","text":"وَيَرْزُقْهُ مِنْ حَيْثُ لَا يَحْتَسِبُ ۚ وَمَن يَتَوَكَّلْ عَلَى ٱللَّهِ فَهُوَ حَسْبُهُۥٓ ۚ إِنَّ ٱللَّهَ بَٰلِغُ أَمْرِهِۦ ۚ قَدْ جَعَلَ ٱللَّهُ لِكُلِّ شَىْءٍۢ قَدْرًۭا","meaning":"الآية بتذكّر إن الرزق ممكن ييجي من باب ما كنتش متوقعه، وإن الله يكفي من توكّل عليه. خُد بالسبب اللي تقدر عليه، وفوّض الباقي لربنا.","dua":"يا رب يسّر لي أسباب الخير، وارزقني رزقًا طيبًا، واهدّي قلبي وأنا باخد بالأسباب."},{"ref":"2:286","surah":"البقرة","text":"لَا يُكَلِّفُ ٱللَّهُ نَفْسًا إِلَّا وُسْعَهَا ۚ لَهَا مَا كَسَبَتْ وَعَلَيْهَا مَا ٱكْتَسَبَتْ ۗ رَبَّنَا لَا تُؤَاخِذْنَآ إِن نَّسِينَآ أَوْ أَخْطَأْنَا ۚ رَبَّنَا وَلَا تَحْمِلْ عَلَيْنَآ إِصْرًۭا كَمَا حَمَلْتَهُۥ عَلَى ٱلَّذِينَ مِن قَبْلِنَا ۚ رَبَّنَا وَلَا تُحَمِّلْنَا مَا لَا طَاقَةَ لَنَا بِهِۦ ۖ وَٱعْفُ عَنَّا وَٱغْفِرْ لَنَا وَٱرْحَمْنَآ ۚ أَنتَ مَوْلَىٰنَا فَٱنصُرْنَا عَلَى ٱلْقَوْمِ ٱلْكَٰفِرِينَ","meaning":"ربنا ما بيكلّفش النفس إلا باللي تقدر عليه. وفي آخر الآية دعاء بالعفو والمغفرة والرحمة، وبطلب المعونة في اللي يشقّ علينا.","dua":"اللهم خفّف عني ما يثقلني، وارزقني عونك على اللي أقدر عليه، وعافيتك فيما لا أملك."},{"ref":"3:173","surah":"آل عمران","text":"ٱلَّذِينَ قَالَ لَهُمُ ٱلنَّاسُ إِنَّ ٱلنَّاسَ قَدْ جَمَعُوا۟ لَكُمْ فَٱخْشَوْهُمْ فَزَادَهُمْ إِيمَٰنًۭا وَقَالُوا۟ حَسْبُنَا ٱللَّهُ وَنِعْمَ ٱلْوَكِيلُ","meaning":"لما المؤمنين اتخوّفوا من عدو اجتمع لهم، زادهم الكلام إيمان وقالوا إن ربنا كافيهم. الآية بتجمع بين الثبات والتوكّل رغم الخوف.","dua":"يا رب ثبّت قلبي لما أخاف، وارزقني القرار الصح، واحفظني من شرّ اللي لا أعلمه."},{"ref":"9:51","surah":"التوبة","text":"قُل لَّن يُصِيبَنَآ إِلَّا مَا كَتَبَ ٱللَّهُ لَنَا هُوَ مَوْلَىٰنَا ۚ وَعَلَى ٱللَّهِ فَلْيَتَوَكَّلِ ٱلْمُؤْمِنُونَ","meaning":"ربنا يأمر نبيّه ﷺ يقول إن اللي يصيبنا هو اللي قدّره الله، وإنه مولانا. المؤمن يتوكّل عليه وهو بيعمل اللي في وسعه.","dua":"اللهم أعنّي أعمل اللي في وسعي، وهب لي الرضا بقضائك، وامنحني هدوءًا وقت الانتظار."},{"ref":"29:60","surah":"العنكبوت","text":"وَكَأَيِّن مِّن دَآبَّةٍۢ لَّا تَحْمِلُ رِزْقَهَا ٱللَّهُ يَرْزُقُهَا وَإِيَّاكُمْ ۚ وَهُوَ ٱلسَّمِيعُ ٱلْعَلِيمُ","meaning":"مخلوقات كتير ما بتدّخرش رزقها، وربنا بيرزقها وبيرزقنا. الآية بتذكّرنا بمَن بيده الرزق، من غير ما تخلّينا نسيب السعي.","dua":"يا رب اكفني همّ الرزق، وافتح لي بابًا حلالًا، وبارك لي في القليل والكثير."}],"grateful":[{"ref":"14:7","surah":"إبراهيم","text":"وَإِذْ تَأَذَّنَ رَبُّكُمْ لَئِن شَكَرْتُمْ لَأَزِيدَنَّكُمْ ۖ وَلَئِن كَفَرْتُمْ إِنَّ عَذَابِى لَشَدِيدٌۭ","meaning":"موسى عليه السلام يذكّر قومه بوعد ربنا بالزيادة لمن شكر، ويحذّرهم من جحود النعمة. افتكر نعمة محددة النهارده واحمد ربنا عليها.","dua":"اللهم زدني شكرًا وحمدًا، وعلّمني أستعمل نعمك في اللي يرضيك."},{"ref":"16:53","surah":"النحل","text":"وَمَا بِكُم مِّن نِّعْمَةٍۢ فَمِنَ ٱللَّهِ ۖ ثُمَّ إِذَا مَسَّكُمُ ٱلضُّرُّ فَإِلَيْهِ تَجْـَٔرُونَ","meaning":"كل نعمة عندنا من ربنا، وإليه بنلجأ وقت الضر. خلي دعاءك حاضر في الرخاء زي ما هو حاضر وقت الشدة.","dua":"يا رب لك الحمد على النعم اللي شايفها واللي ما انتبهتش لها، فلا تجعلني أنسى فضلك."},{"ref":"31:12","surah":"لقمان","text":"وَلَقَدْ ءَاتَيْنَا لُقْمَٰنَ ٱلْحِكْمَةَ أَنِ ٱشْكُرْ لِلَّهِ ۚ وَمَن يَشْكُرْ فَإِنَّمَا يَشْكُرُ لِنَفْسِهِۦ ۖ وَمَن كَفَرَ فَإِنَّ ٱللَّهَ غَنِىٌّ حَمِيدٌۭ","meaning":"من الحكمة اللي أعطاها ربنا للقمان إنه أمره بالشكر. نفع الشكر بيرجع للإنسان نفسه، وربنا غني وحميد.","dua":"اللهم ارزقني حكمة أعرف بيها قيمة نعمك، واجعل شكري صادقًا في كلامي وعملي."},{"ref":"27:40","surah":"النمل","text":"قَالَ ٱلَّذِى عِندَهُۥ عِلْمٌۭ مِّنَ ٱلْكِتَٰبِ أَنَا۠ ءَاتِيكَ بِهِۦ قَبْلَ أَن يَرْتَدَّ إِلَيْكَ طَرْفُكَ ۚ فَلَمَّا رَءَاهُ مُسْتَقِرًّا عِندَهُۥ قَالَ هَٰذَا مِن فَضْلِ رَبِّى لِيَبْلُوَنِىٓ ءَأَشْكُرُ أَمْ أَكْفُرُ ۖ وَمَن شَكَرَ فَإِنَّمَا يَشْكُرُ لِنَفْسِهِۦ ۖ وَمَن كَفَرَ فَإِنَّ رَبِّى غَنِىٌّۭ كَرِيمٌۭ","meaning":"لما سليمان عليه السلام شاف العرش عنده، نسب النعمة لفضل ربنا وشافها اختبارًا للشكر. النعمة فرصة تفتكر المُنعِم وتعمل بيها خير.","dua":"يا رب لما توسّع عليّ، خلّيني أنسب الفضل ليك وأشارك غيري من الخير اللي رزقتني بيه."},{"ref":"55:13","surah":"الرحمن","text":"فَبِأَىِّ ءَالَآءِ رَبِّكُمَا تُكَذِّبَانِ","meaning":"الآية بتخاطب الإنس والجن وتذكّرهم بنعم ربهم. جرّب تسمّي نعمة صغيرة بتعدّي عليها كل يوم من غير ما تاخد بالك.","dua":"اللهم افتح عينيّ على نعمك في التفاصيل الصغيرة، وارزقني دوام الحمد عليها."}],"sad":[{"ref":"94:5","surah":"الشرح","text":"فَإِنَّ مَعَ ٱلْعُسْرِ يُسْرًا","meaning":"ربنا يطمّن نبيّه ﷺ إن مع الضيق يسرًا. الآية بتفتح باب الرجاء، من غير ما تطلب منك تنكر اللي موجعك.","dua":"يا رب اجعل لي مع ضيقي يسرًا، وارزقني صبرًا ورحمة وأنا باعدّي اليوم ده."},{"ref":"12:86","surah":"يوسف","text":"قَالَ إِنَّمَآ أَشْكُوا۟ بَثِّى وَحُزْنِىٓ إِلَى ٱللَّهِ وَأَعْلَمُ مِنَ ٱللَّهِ مَا لَا تَعْلَمُونَ","meaning":"يعقوب عليه السلام شكا همّه وحزنه لربنا ورجا رحمته. ممكن تدعي وتقول لربنا باللي في قلبك من غير ما تتظاهر إنك بخير.","dua":"اللهم أنت تعلم ما أحزنني، فخفّف عني وارزقني الصحبة الطيبة والعون."},{"ref":"39:53","surah":"الزمر","text":"۞ قُلْ يَٰعِبَادِىَ ٱلَّذِينَ أَسْرَفُوا۟ عَلَىٰٓ أَنفُسِهِمْ لَا تَقْنَطُوا۟ مِن رَّحْمَةِ ٱللَّهِ ۚ إِنَّ ٱللَّهَ يَغْفِرُ ٱلذُّنُوبَ جَمِيعًا ۚ إِنَّهُۥ هُوَ ٱلْغَفُورُ ٱلرَّحِيمُ","meaning":"ربنا ينادي اللي أسرفوا على نفسهم ألّا ييأسوا من رحمته. باب المغفرة مفتوح لمن تاب ورجع، مهما كان اللي فات.","dua":"يا رب اغفر لي اللي فات، وأعنّي أرجع إليك، وارزقني أملًا في رحمتك."},{"ref":"21:87","surah":"الأنبياء","text":"وَذَا ٱلنُّونِ إِذ ذَّهَبَ مُغَٰضِبًۭا فَظَنَّ أَن لَّن نَّقْدِرَ عَلَيْهِ فَنَادَىٰ فِى ٱلظُّلُمَٰتِ أَن لَّآ إِلَٰهَ إِلَّآ أَنتَ سُبْحَٰنَكَ إِنِّى كُنتُ مِنَ ٱلظَّٰلِمِينَ","meaning":"يونس عليه السلام نادى ربنا في الظلمات بالتوحيد والتسبيح واعترف بخطئه. الآية بتذكّرنا إن باب الدعاء مفتوح حتى في أشد الضيق.","dua":"اللهم لا تتركني للضيق، ويسّر لي التوبة، وافتح لي من فضلك باب فرج."},{"ref":"2:153","surah":"البقرة","text":"يَٰٓأَيُّهَا ٱلَّذِينَ ءَامَنُوا۟ ٱسْتَعِينُوا۟ بِٱلصَّبْرِ وَٱلصَّلَوٰةِ ۚ إِنَّ ٱللَّهَ مَعَ ٱلصَّٰبِرِينَ","meaning":"ربنا يوجّه المؤمنين يستعينوا بالصبر والصلاة، ويطمّنهم إنه مع الصابرين. ممكن تبدأ باستعانة بسيطة على قد طاقتك.","dua":"يا رب أعنّي بالصبر والصلاة، وارزقني قوّة أطلب بيها المساعدة لما أحتاجها."}],"passionless":[{"ref":"53:39","surah":"النجم","text":"وَأَن لَّيْسَ لِلْإِنسَٰنِ إِلَّا مَا سَعَىٰ","meaning":"الآية بتربط أجر الإنسان بسعيه. لو البداية تقيلة عليك، افتكر إن خطوة صغيرة تقدر تعملها النهارده هي سعي ليك.","dua":"يا رب بارك في سعيي ولو كان قليلًا، وأعنّي أبدأ من غير ما أنتظر الحماس."},{"ref":"29:69","surah":"العنكبوت","text":"وَٱلَّذِينَ جَٰهَدُوا۟ فِينَا لَنَهْدِيَنَّهُمْ سُبُلَنَا ۚ وَإِنَّ ٱللَّهَ لَمَعَ ٱلْمُحْسِنِينَ","meaning":"ربنا يعد اللي يجاهدوا في سبيله بالهداية لطرق الخير، ويبيّن إنه مع المحسنين. الطريق بيتفتح بالسعي والصبر، مش بالحماس وحده.","dua":"اللهم دلّني على خير أقدر أداوم عليه، وثبّتني لما البداية تبقى صعبة."},{"ref":"99:7","surah":"الزلزلة","text":"فَمَن يَعْمَلْ مِثْقَالَ ذَرَّةٍ خَيْرًۭا يَرَهُۥ","meaning":"حتى الخير اللي وزنه صغير جدًا، صاحبه هيشوفه. متستصغرش كلمة طيبة أو ذكر قلته بصدق.","dua":"يا رب تقبّل مني العمل الصغير، وبارك فيه، وخلّيني ما أستصغرش فرصة للخير."},{"ref":"2:148","surah":"البقرة","text":"وَلِكُلٍّۢ وِجْهَةٌ هُوَ مُوَلِّيهَا ۖ فَٱسْتَبِقُوا۟ ٱلْخَيْرَٰتِ ۚ أَيْنَ مَا تَكُونُوا۟ يَأْتِ بِكُمُ ٱللَّهُ جَمِيعًا ۚ إِنَّ ٱللَّهَ عَلَىٰ كُلِّ شَىْءٍۢ قَدِيرٌۭ","meaning":"في سياق الكلام عن القبلة، ربنا يدعونا للمبادرة بالخيرات ويذكّرنا إنه هيجمعنا يوم القيامة. اختار خيرًا قريب منك وابدا بيه.","dua":"اللهم وفّقني أسبق نفسي لعمل خير النهارده، وأخلص لك النية فيه."},{"ref":"11:115","surah":"هود","text":"وَٱصْبِرْ فَإِنَّ ٱللَّهَ لَا يُضِيعُ أَجْرَ ٱلْمُحْسِنِينَ","meaning":"ربنا يأمر نبيّه ﷺ بالصبر، ويؤكد إنه ما بيضيّعش أجر المحسنين. حتى لو مش شايف نتيجة دلوقتي، الإحسان عند ربنا له أجره.","dua":"يا رب أعنّي أُحسن حتى لما ما أشوفش نتيجة سريعة، وارزقني الصبر والثبات."}]};
const MoodCards = {
    KEY: 'hasanat.moodcards.v1',
    current(key) {
        const n = (store.get(this.KEY, {}) || {})[key];
        const cards = MOOD_CARDS[key];
        return cards[Number.isInteger(n) && n >= 0 && n < cards.length ? n : 0];
    },
    next(key) {
        if (!Object.hasOwn(MOOD_CARDS, key)) return;
        const positions = store.get(this.KEY, {}) || {}, n = positions[key];
        positions[key] = Number.isInteger(n) && n >= 0 ? (n + 1) % MOOD_CARDS[key].length : 0;
        store.set(this.KEY, positions);
    },
    advance(key) { this.next(key); render(); },
};
window.MoodCards = MoodCards;
/* Offline icons; shape and color are independent of the device's emoji fonts. */
const MOOD_ICONS = {
    distracted: ['#a7cbff', '<path d="M4 8h12a2.5 2.5 0 1 0-2.5-2.5M3 12h16a2 2 0 1 1-2 2M6 16h6a2 2 0 1 1-2 2"/>'],
    anxious: ['#8fe4eb', '<path d="M2 9c2.5-3 5.5-3 8 0s5.5 3 8 0c1-1 2-1.5 4-1.5M2 14c2.5-3 5.5-3 8 0s5.5 3 8 0c1-1 2-1.5 4-1.5M2 19c2.5-3 5.5-3 8 0s5.5 3 8 0c1-1 2-1.5 4-1.5"/>'],
    grateful: ['#ffbcd2', '<path d="M12 10c-5-3-3-8 0-8s5 5 0 8Zm2 1c3-5 8-3 8 0s-5 5-8 0Zm-2 2c5 3 3 8 0 8s-5-5 0-8Zm-2-2c-3 5-8 3-8 0s5-5 8 0Z"/><circle cx="12" cy="11.5" r="1" fill="currentColor" stroke="none"/>'],
    sad: ['#c5c4ff', '<path d="M5.5 14a3.5 3.5 0 0 1-.5-7 5.5 5.5 0 0 1 10.5-.5 3.8 3.8 0 1 1 3 7.5Zm2 3-1 3m6-3-1 3m6-3-1 3"/>'],
    passionless: ['#ffd391', '<path d="M12 3c.5 3-3.5 4.2-3.5 7a3.5 3.5 0 0 0 7 0c0-1.7-.8-2.9-2-3.7M11.5 13.5v2M8.5 16h7v5h-7zm-2 5h11"/>'],
};
function moodIcon(key) {
    const [ink, paths] = MOOD_ICONS[key] || MOOD_ICONS.distracted;
    return `<svg class="mood-symbol" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" style="color:${ink}">${paths}</svg>`;
}
const MoodState = {
    dayKey() { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); },
    today() { const s = store.get('hasanat.mood.v1', null); return s && s.day === this.dayKey() ? s.mood : null; },
    pick(key) {
        store.set('hasanat.mood.v1', { day: this.dayKey(), mood: key });
        document.documentElement.dataset.mood = key;
        MoodCards.next(key);
        if (location.hash === '#/rx/' + key) render();
        else location.hash = '#/rx/' + key;
    },
};
window.MoodState = MoodState;

/* Original procedural nature sound: a filtered, slowly modulated noise bed, no third-party recording.
   Generated in memory only on a user's tap; no network request and no audio download. */
const MoodQuiet = {
    sounds: {
        distracted: ['هوا هادي', 0.025, 0.44, 0.020],
        anxious: ['مطر خفيف', 0.12, 0.73, 0.012],
        grateful: ['خرير مية خفيف', 0.075, 0.34, 0.11],
        sad: ['موج هادي', 0.038, 0.60, 0.085],
        passionless: ['نسيم الصبح', 0.051, 0.48, 0.046],
    },
    url: null, key: null,
    label(key) { return this.sounds[key][0]; },
    make(key) {
        const [ , smooth, texture, swell] = this.sounds[key];
        const rate = 12000, seconds = 120, count = rate * seconds;
        const buf = new ArrayBuffer(44 + count * 2), v = new DataView(buf);
        const ascii = (p, text) => { for (let i = 0; i < text.length; i++) v.setUint8(p+i, text.charCodeAt(i)); };
        ascii(0, 'RIFF'); v.setUint32(4, 36 + count * 2, true); ascii(8, 'WAVE'); ascii(12, 'fmt ');
        v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
        v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
        ascii(36, 'data'); v.setUint32(40, count * 2, true);
        let seed = 2166136261, soft = 0, hush = 0;
        for (let i = 0; i < key.length; i++) seed = Math.imul(seed ^ key.charCodeAt(i), 16777619);
        for (let i = 0; i < count; i++) {
            seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
            const noise = (seed >>> 0) / 2147483648 - 1, t = i / rate;
            soft += smooth * (noise - soft);
            hush += 0.008 * (soft - hush);
            const fade = Math.max(0, Math.min(1, t / 2.6, (seconds - t) / 4));
            const waves = .58 + .27 * Math.sin(t * Math.PI * 2 * swell) + .12 * Math.sin(t * 1.91);
            v.setInt16(44 + i*2, Math.round((soft * (1-texture) + hush*texture) * waves * fade * 11500), true);
        }
        return new Blob([buf], { type: 'audio/wav' });
    },
    play(key) {
        if (!Object.hasOwn(this.sounds, key)) return;
        try {
            if (this.key !== key || !this.url) {
                if (this.url) URL.revokeObjectURL(this.url);
                this.url = URL.createObjectURL(this.make(key)); this.key = key;
            }
            Player.playFile(this.url, this.label(key), 'دقيقتين هدوء · صدقة يومية');
        } catch {
            const message = $('#mood-audio-status');
            if (message) message.textContent = 'الصوت مش متاح على الجهاز ده.';
        }
    },
};
window.MoodQuiet = MoodQuiet;

const SeerahState = {
    get() { return store.get('hasanat.seerah.v1', {}); },
    mark(n) { const s = this.get(); if (!s[n]) { s[n] = Date.now(); store.set('hasanat.seerah.v1', s); } },
};
/* ---------- مسلسل السيرة: gated episodes ---------- */
const SERIES_TOTAL = 102;
const SERIES_DHIKR = [['سبحان الله', 'التسبيح'], ['أستغفر الله', 'الاستغفار'], ['اللهم صلِّ وسلِّم على نبينا محمد', 'الصلاة على النبي'], ['لا حول ولا قوة إلا بالله', 'الحوقلة']];
const SeriesState = {
    get() { return store.get('hasanat.series.v1', { unlocked: 1, count: 0 }); },
    save(s) { store.set('hasanat.series.v1', s); },
    gate(k) { // gate to open episode k (k >= 2)
        if (k % 10 === 0) return { type: 'dua', need: 1 };
        const g = k - 1; // 2..6 -> x10, then 20, 30, 40, 50
        const need = g <= 5 ? 10 : Math.min(50, (g - 4) * 10);
        const d = SERIES_DHIKR[(k - 2) % 4]; // consecutive episodes never repeat the same dhikr
        return { type: 'dhikr', need, text: d[0], name: d[1] };
    },
    tap() { const s = this.get(), g = this.gate(s.unlocked + 1); if (g.type === 'dhikr' && s.count < g.need) { s.count++; this.save(s); } return s.count; },
    open() { const s = this.get(), g = this.gate(s.unlocked + 1); if (g.type === 'dhikr' && s.count < g.need) return false; if (s.unlocked < SERIES_TOTAL) { s.unlocked++; s.count = 0; this.save(s); } return true; },
};
window.SeriesState = SeriesState;
const Series = {
    tap(n) {
        const g = SeriesState.gate(n); const c = SeriesState.tap();
        const el = document.getElementById('series-left'); if (el) el.textContent = ar(c) + ' / ' + ar(g.need);
        if (navigator.vibrate) navigator.vibrate(8);
        if (c >= g.need) { const b = document.getElementById('series-go'); if (b) b.disabled = false; }
    },
    doOpen(n) { if (SeriesState.open()) { location.hash = '#/seerah/' + n; render(); } },
};
window.Series = Series;
const ShareApp = {
    URL: 'https://sadqa-omar-app.github.io/',
    async go() {
        const data = { title: 'صدقة يومية', text: 'تطبيق صدقة يومية: مواقيت الصلاة والأذكار والمصحف والسور الصوتية، بيشتغل بدون نت. افتح اللينك:', url: this.URL };
        try { if (navigator.share) { await navigator.share(data); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
        try { await navigator.clipboard.writeText(data.text + ' ' + this.URL); this.toast('اتنسخ اللينك، الصقه في أي رسالة'); return; } catch (e) {}
        window.prompt('انسخ اللينك وابعته:', this.URL);
    },
    toast(t) { const d = document.createElement('div'); d.className = 'share-toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2600); },
};
window.ShareApp = ShareApp;
window.SeerahState = SeerahState;

const GardenState = {
    dayKey() { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); },
    get() { return store.get('hasanat.garden.v1', { lastWater: '' }); },
    wateredToday() {
        const ch = store.get('hasanat.challenge.v1', null);
        const dk = this.dayKey();
        const chToday = ch && ch.day === dk && (ch.istighfar || ch.tasbih || ch.tahlil || ch.salawat);
        const dh = store.get('hasanat.dhikr.v1', null);
        let dhToday = false;
        if (dh) { for (const k of ['morning', 'evening']) { const v = dh[k]; if (v && v.day === dk && (v.done || []).some(Boolean)) dhToday = true; }
        }
        if (chToday || dhToday) { const g = this.get(); if (g.lastWater !== dk) { g.lastWater = dk; store.set('hasanat.garden.v1', g); } return true; }
        return false;
    },
    story(i) {
        const f = DATA.garden[i];
        alert('🌸 ' + f.n + '\n\n' + f.story);
    },
};
window.GardenState = GardenState;

const SecretState = {
    dayKey() { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); },
    today() {
        const dk = this.dayKey();
        let idx = 0; for (const c of dk) idx = (idx * 31 + c.charCodeAt(0)) % 997;
        idx = idx % DATA.secrets.length;
        const st = store.get('hasanat.secrets.v1', {});
        return { text: DATA.secrets[idx], opened: !!(st[dk] && st[dk].opened), idx };
    },
    open() {
        const dk = this.dayKey(); const st = store.get('hasanat.secrets.v1', {});
        st[dk] = st[dk] || {}; st[dk].opened = true; store.set('hasanat.secrets.v1', st); render();
    },
    check() {
        const dk = this.dayKey(); const st = store.get('hasanat.secrets.v1', {});
        st[dk] = st[dk] || {}; st[dk].done = true; store.set('hasanat.secrets.v1', st); render();
    },
    doneToday() { const st = store.get('hasanat.secrets.v1', {}); const d = st[this.dayKey()]; return !!(d && d.done); },
};
window.SecretState = SecretState;

const RippleState = {
    get() { return store.get('hasanat.deeds.v1', []); },
    add(kind) {
        const ds = this.get();
        const sky = document.getElementById('ripple-sky');
        let x = 50, y = 50;
        if (sky) { const r = sky.getBoundingClientRect(); x = 15 + Math.random() * 70; y = 15 + Math.random() * 70; }
        ds.push({ kind, at: Date.now(), x: Math.round(x), y: Math.round(y) });
        if (ds.length > 300) ds.shift();
        store.set('hasanat.deeds.v1', ds);
        render();
    },
};
window.RippleState = RippleState;



const Challenge = {
    bump(k) {
        const key = DayKey.today();
        let ch = store.get('hasanat.challenge.v1', null);
        if (!ch || ch.day !== key) ch = { day: key, istighfar: 0, tasbih: 0, tahlil: 0, salawat: 0 };
        const before = ch[k] || 0;
        ch[k] = before + 1;
        store.set('hasanat.challenge.v1', ch);
        // the moment this challenge is finished for the day, its own counter moves once
        const goal = CH_GOALS[k] || 1;
        if (before < goal && ch[k] >= goal) Streaks.hit(k);
        render();
    },
};
window.Challenge = Challenge;

const MushafState = {
    page: store.get('hasanat.bookmark.v1', 1),
    get bookmark() { return store.get('hasanat.bookmark.v1', 1); },
    go(p) { if (p >= 1 && p <= 604) { this.page = p; try { const s = new Audio('audio/sfx-page.mp3'); s.volume = 0.35; s.play().catch(() => {}); } catch (e) {} render(); window.scrollTo(0, 0); } },
    goInput() { const v = parseInt(($('#goto-page') || {}).value, 10); if (v) this.go(v); },
    mark() { store.set('hasanat.bookmark.v1', this.page); render(); },
};
window.MushafState = MushafState;

AudioLib.downloadOne = async function (n) {
    const s = AUDIO_SURAHS.find((x) => x.n === n);
    if (!s || this.state.finished[n]) return;
    await this.open();
    try { await this.downloadSurah(s); } catch (e) { console.warn(e); }
    render();
};

const Qibla = {
    heading: null,
    enable: async function () {
        try {
            const DOE = window.DeviceOrientationEvent;
            if (DOE && typeof DOE.requestPermission === 'function') {
                const res = await DOE.requestPermission();
                if (res !== 'granted') { this.showMsg('حساس الاتجاه غير مسموح. اتجاه القبلة من القاهرة نحو ' + ar(Math.round(QIBLA_BEARING)) + '° من الشمال.'); return; }
            }
            window.addEventListener('deviceorientation', (e) => {
                const h = typeof e.webkitCompassHeading === 'number' ? e.webkitCompassHeading : e.alpha != null ? (360 - e.alpha) % 360 : null;
                if (h != null) { this.heading = h; this.draw(); }
            }, true);
            this.draw();
        } catch { this.showMsg('حساس الاتجاه غير متاح على هذا الجهاز.'); }
    },
    showMsg(m) { const b = $('#qibla-body'); if (b) b.innerHTML = `<p class="note">${esc(m)}</p>`; },
    draw() {
        const b = $('#qibla-body'); if (!b) return;
        if (this.heading == null) { b.innerHTML = '<p class="note">بانتظار حساس الاتجاه… حرّك هاتفك قليلًا.</p>'; return; }
        const angle = ((QIBLA_BEARING - this.heading) + 360) % 360;
        b.innerHTML = `<div class="salah-compass" dir="ltr">
            <div class="salah-compass-dial"><span class="salah-compass-n">N</span>
                <div class="salah-compass-needle" style="transform:rotate(${angle}deg)"><span class="salah-compass-kaaba">🕋</span></div>
            </div>
            <p class="note">لفّ هاتفك حتى تشير الإبرة للأعلى، فذلك اتجاه القبلة إن شاء الله.</p>
        </div>`;
    },
};
window.Qibla = Qibla;

/* ---------- router + render ---------- */
function route() {
    const h = location.hash || '#/';
    const parts = h.replace(/^#\//, '').split('/');
    return parts;
}
function render() {
    if (!DATA.adhkar) return;
    const now = Tick.now;
    const [v, arg, arg2] = route();
    let html;
    switch (v) {
        case '': html = Views.home(now); break;
        case 'calendar': html = Views.calendar(now); break;
        case 'duas': html = Views.duas(); break;
        case 'khatma': html = Views.khatma(); break;
        case 'adhkar': html = Views.adhkar(now, arg === 'evening' ? 'evening' : 'morning'); break;
        case 'ruqyah': html = Views.ruqyah(); break;
        case 'mushaf': html = DATA.tajweed ? Views.mushaf(now) : Views.loading(); break;
        case 'ayah': html = DATA.tafsir ? Views.ayahDay(now) : Views.loading(); break;
        case 'nawawi': html = Views.nawawi(); break;
        case 'asma': html = Views.asma(); break;
        case 'challenge': html = Views.challenge(now); break;
        case 'qibla': html = Views.qibla(); break;
        case 'audio': html = DATA.quran ? Views.audio() : Views.loading(); break;
        case 'ramadan': html = Views.ramadan(now); break;
        case 'fadl': html = arg ? Views.fadlDay(parseInt(arg, 10) || 1) : Views.fadl(now); break;
        case 'mood': html = Views.mood(); break;
        case 'rx': html = Views.rx(arg || MoodState.today() || 'grateful'); break;
        case 'seerah': html = DATA.seerah ? (arg ? Views.seerahPart(parseInt(arg, 10) || 1) : Views.seerah()) : Views.loading(); break;
        case 'sahaba': html = DATA.sahaba ? (arg2 ? Views.sahabaPart(arg, parseInt(arg2, 10) || 1) : Views.sahaba(arg)) : Views.loading(); break;
        case 'wheel': html = Views.wheel(); break;
        case 'treasures': html = DATA.adhkar ? Views.treasures() : Views.loading(); break;
        case 'garden': html = Views.garden(); break;
        case 'secrets': html = Views.secrets(); break;
        case 'ripple': html = Views.ripple(now); break;
        default: html = Views.home(now);
    }
    root.innerHTML = html;
    Player.syncUI();
}
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });

const Tick = { now: new Date(), sig: '' };
function patchDl() {
    const el = document.getElementById('dl-card');
    if (el) el.outerHTML = Views.dlCard();
    else render();
}
function tickSig(now, v) {
    if (v === 'ramadan') {
        const t = ramadanTarget(now);
        return t ? t.label + '|' + Math.floor(t.at / 60000) : 'x';
    }
    const times = prayerTimes(now);
    const n = nextPrayer(now, times);
    return n.name + '|' + Math.floor(n.at / 60000);
}
setInterval(() => {
    const now = Tick.now = new Date();
    const [v] = route();
    if (v !== '' && v !== 'ramadan') return;
    const sig = tickSig(now, v);
    const clock = document.getElementById('hero-clock');
    const timer = document.getElementById('cd-timer');
    if (sig !== Tick.sig || !timer) { Tick.sig = sig; render(); return; }
    if (clock) clock.textContent = clockFmt.format(now);
    if (timer) {
        if (v === 'ramadan') {
            const t = ramadanTarget(now);
            if (t) {
                const d = Math.max(0, t.at - now);
                timer.textContent = ar(pad2(Math.floor(d / 3600000)) + ':' + pad2(Math.floor((d % 3600000) / 60000)) + ':' + pad2(Math.floor((d % 60000) / 1000)));
            }
        } else {
            const times = prayerTimes(now);
            const n = nextPrayer(now, times);
            const d = Math.max(0, n.at - now);
            timer.textContent = ar(pad2(Math.floor(d / 3600000)) + ':' + pad2(Math.floor((d % 3600000) / 60000)) + ':' + pad2(Math.floor((d % 60000) / 1000)));
        }
    }
}, 1000);

/* ---------- عجلة الحسنات ---------- */
const WHEEL_SLOTS = [
    { id: 1, t: 'تسبيح ١٠', ic: '📿', kind: 'dhikr', n: 10, phrase: 'سبحان الله وبحمده، سبحان الله العظيم', light: true, w: 1, c: '#2f6b57' },
    { id: 2, t: 'استغفار ١٠', ic: '🤲', kind: 'dhikr', n: 10, phrase: 'أستغفر الله العظيم الذي لا إله إلا هو الحي القيوم وأتوب إليه', light: true, w: 1, c: '#3a7a8a' },
    { id: 3, t: 'صلاة على النبي ١٠', ic: '🌹', kind: 'dhikr', n: 10, phrase: 'اللهم صلِّ وسلِّم على نبينا محمد', light: true, w: 1, c: '#7a5f9a' },
    { id: 4, t: 'آية النهارده', ic: '✨', kind: 'ayah', big: true, w: 1, c: '#a8893f' },
    { id: 5, t: 'قصة في دقيقة', ic: '📜', kind: 'story', big: true, fixed: 0.20, c: '#8a5a3c' },
    { id: 6, t: 'حسنة سرية', ic: '🤫', kind: 'secret', big: true, fixed: 0.15, c: '#3d6e9c' },
    { id: 7, t: 'ادعي لعمر دلوقتي', ic: '💚', kind: 'dua', fixed: 0.25, c: '#2e8b6a' },
    { id: 8, t: 'خانة نادرة', ic: '💎', kind: 'rare', big: true, w: 1, c: '#b0507a' },
];
const WHEEL_DUA_SHARE = 0.25;
const WheelState = {
    dayKey() { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); },
    yesterdayKey() { const y = new Date(Date.now() - 86400000); return y.getFullYear() + '-' + (y.getMonth() + 1) + '-' + y.getDate(); },
    /* fixed odds (Omar): ادعي لعمر 25%, قصة في دقيقة 20%, حسنة سرية 15%; the other five share 40% evenly (8% each) */
    fracs() {
        const fixed = WHEEL_SLOTS.reduce((t, x) => t + (x.fixed || 0), 0);
        const n = WHEEL_SLOTS.filter((x) => !x.fixed).length;
        return WHEEL_SLOTS.map((x) => (x.fixed ? x.fixed : (1 - fixed) / n));
    },
    get() {
        const dk = this.dayKey();
        let st = store.get('hasanat.wheel.v1', null);
        if (!st || st.day !== dk) {
            st = { day: dk, fracs: this.fracs(), spins: [], rot: (st && st.rot) ? st.rot % 360 : 0 };
            store.set('hasanat.wheel.v1', st);
        }
        return st;
    },
    save(st) { store.set('hasanat.wheel.v1', st); },
    canSpin(st) { return !this.busy && (st.spins.length === 0 || (st.spins.length === 1 && st.spins[0].done)); },
    busy: false,
    pick(st) {
        let r = Math.random(), acc = 0;
        for (let i = 0; i < st.fracs.length; i++) { acc += st.fracs[i]; if (r < acc) return i; }
        return st.fracs.length - 1;
    },
    clip(s, n) { s = String(s || '').replace(/\s+/g, ' ').trim(); if (s.length <= n) return s; const c = s.slice(0, n); return c.slice(0, Math.max(c.lastIndexOf(' '), n - 20)) + '…'; },
    payload(slot) {
        if (slot.kind === 'ayah') {
            const all = DATA.quran.pages.flat();
            for (let k = 0; k < 200; k++) {
                const a = all[Math.floor(Math.random() * all.length)];
                const tf = DATA.tafsir[a[0] + ':' + a[1]] || '';
                if (tf.length >= 40 && String(a[2]).length >= 20 && String(a[2]).length <= 170) {
                    return { sura: DATA.quran.surahNames[a[0]] || ('سورة ' + a[0]), n: a[1], text: a[2], tafsir: this.clip(tf, 105) };
                }
            }
            const a = all[0]; return { sura: 'الفاتحة', n: a[1], text: a[2], tafsir: '' };
        }
        if (slot.kind === 'story') {
            const all = DATA.stories;
            const SK = 'hasanat.stories.seen.v2.' + all.length;
            let seen = store.get(SK, []).filter((i) => i < all.length);
            if (seen.length >= all.length) seen = [];
            const left = []; for (let i = 0; i < all.length; i++) if (!seen.includes(i)) left.push(i);
            const i = left[Math.floor(Math.random() * left.length)];
            seen.push(i); store.set(SK, seen);
            return { i };
        }
        if (slot.kind === 'rare') {
            const pool = [];
            ['morning', 'evening', 'ruqyah'].forEach((k) => DATA.adhkar[k].forEach((d, i) => { if (d.fadl) pool.push(k + ':' + i); }));
            const owned = store.get('hasanat.treasures.v1', []);
            const fresh = pool.filter((x) => !owned.includes(x));
            const list = fresh.length ? fresh : pool;
            const id = list[Math.floor(Math.random() * list.length)];
            const isNew = !owned.includes(id);
            if (isNew) { owned.push(id); store.set('hasanat.treasures.v1', owned); }
            return { id, isNew };
        }
        return {};
    },
    spin() {
        const st = this.get();
        if (!this.canSpin(st)) return;
        if (!(DATA.quran && DATA.tafsir && DATA.stories)) return;
        this.busy = true;
        const i = this.pick(st);
        const slot = WHEEL_SLOTS[i];
        let start = 0; for (let k = 0; k < i; k++) start += st.fracs[k] * 360;
        const span = st.fracs[i] * 360;
        const target = start + span * (0.2 + Math.random() * 0.6);      // pointer is at the top (0deg)
        const cur = ((st.rot % 360) + 360) % 360;
        const delta = (360 - target - cur + 720) % 360;
        const rot = st.rot + 360 * 5 + delta;
        const g = document.getElementById('wheel-rotor');
        const btn = document.getElementById('wheel-spin');
        if (btn) btn.disabled = true;
        if (g) { g.style.transition = 'transform 4.2s cubic-bezier(.12,.62,.08,1)'; g.style.transform = 'rotate(' + rot + 'deg)'; }
        const finish = () => {
            if (!WheelState.busy) return;
            WheelState.busy = false;
            const s2 = WheelState.get();
            s2.rot = rot;
            s2.spins.push({ slot: slot.id, p: WheelState.payload(slot), done: false, cnt: 0, at: Date.now() });
            WheelState.save(s2);
            render();
        };
        setTimeout(finish, g ? 4300 : 0);
    },
    tap() { const st = this.get(); const sp = st.spins[st.spins.length - 1]; if (!sp || sp.done) return; const slot = WHEEL_SLOTS[sp.slot - 1]; if (sp.cnt < (slot.n || 0)) { sp.cnt++; this.save(st); render(); } },
    done() {
        const st = this.get(); const sp = st.spins[st.spins.length - 1];
        if (!sp || sp.done) return;
        sp.done = true; this.save(st);
        const dk = this.dayKey();
        const g = store.get('hasanat.garden.v1', { lastWater: '' });
        if (g.lastWater !== dk) { g.lastWater = dk; store.set('hasanat.garden.v1', g); }
        render();
    },
};
window.WheelState = WheelState;

const WHEEL_ICONS = [
    '<circle cx="12" cy="11" r="6.5" stroke-dasharray="1 2.4"/><path d="M12 17.5v3m-1 1h2"/>',
    '<path d="M12 20c-3-2-6-2-7-5L2.5 9.5l2-1 3 4V7.5a1.4 1.4 0 1 1 2.8 0v4m1.7 8.5c3-2 6-2 7-5l2.5-5.5-2-1-3 4V7.5a1.4 1.4 0 1 0-2.8 0v4"/>',
    '<path d="M12 14a5 5 0 1 0-5-5c0 2.4 2 5 5 5Zm0 0v7m0-3s-2-3-5-3m5 3s2-3 5-3m-7-7a2 2 0 0 1 2-2"/>',
    '<path d="M12 3c1.4 4.5 4.5 7.6 9 9-4.5 1.4-7.6 4.5-9 9-1.4-4.5-4.5-7.6-9-9 4.5-1.4 7.6-4.5 9-9Z"/>',
    '<path d="M6 4h11a2 2 0 0 1 2 2v1H9v12H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Zm3 15h9a2 2 0 0 0 2-2v-1H9m2-5h5m-5 2h3"/>',
    '<path d="M3 12c5-7 13-7 18 0-5 7-13 7-18 0Zm2 7L19 5M10 10a3 3 0 0 0 4 4"/>',
    '<path d="M12 20 4 12a4.5 4.5 0 0 1 6.5-6L12 7.4 13.5 6A4.5 4.5 0 0 1 20 12Z"/>',
    '<path d="M3 9l4-5h10l4 5-9 11Zm0 0h18M8 9l4 11 4-11m-8 0 4-5 4 5"/>',
];
function wheelIcon(id, x, y, size) {
    const pos = size ? `x="${x}" y="${y}" width="${size}" height="${size}"` : '';
    return `<svg ${pos} class="${size ? 'wheel-slice-icon' : 'app-inline-icon'}" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="${size ? '#fff7df' : 'currentColor'}" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${WHEEL_ICONS[id - 1]}</svg>`;
}
function wheelMark() {
    return '<svg class="app-inline-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18M6 6l12 12M6 18 18 6"/><circle cx="12" cy="12" r="2" fill="#162720"/></svg>';
}
function wheelSvg(st) {
    const R = 150, cx = 160, cy = 160;
    let a0 = 0, out = '';
    WHEEL_SLOTS.forEach((s, i) => {
        const a1 = a0 + st.fracs[i] * 360;
        const p = (a) => [cx + R * Math.sin(a * Math.PI / 180), cy - R * Math.cos(a * Math.PI / 180)];
        const [x0, y0] = p(a0), [x1, y1] = p(a1);
        const large = a1 - a0 > 180 ? 1 : 0;
        out += `<path d="M${cx},${cy} L${x0.toFixed(2)},${y0.toFixed(2)} A${R},${R} 0 ${large} 1 ${x1.toFixed(2)},${y1.toFixed(2)} Z" fill="${s.c}" stroke="#0c1410" stroke-width="2"/>`;
        const mid = (a0 + a1) / 2;
        const rad = (m, r) => [cx + r * Math.sin(m * Math.PI / 180), cy - r * Math.cos(m * Math.PI / 180)];
        const rotT = mid < 180 ? mid - 90 : mid + 90;      // text runs along the radius, never upside down
        const [lx, ly] = rad(mid, 75);
        const [ex, ey] = rad(mid, 131);
        const wide = (a1 - a0) >= 40;
        const iconSize = wide ? 18 : 16;
        out += `<text class="wheel-slice-label" direction="rtl" transform="translate(${lx.toFixed(1)},${ly.toFixed(1)}) rotate(${rotT.toFixed(1)})" text-anchor="middle" dominant-baseline="middle" font-size="${wide ? 12.5 : 10.5}" fill="#fff6dc" font-weight="700" style="paint-order:stroke;stroke:rgba(0,0,0,.35);stroke-width:1.6px">${esc(s.t)}</text>`;
        out += wheelIcon(s.id, (ex - iconSize / 2).toFixed(1), (ey - iconSize / 2).toFixed(1), iconSize);
        a0 = a1;
    });
    return `<svg viewBox="0 0 320 320" class="wheel-svg" aria-label="عجلة الحسنات"><g id="wheel-rotor" style="transform-origin:160px 160px;transform:rotate(${st.rot}deg)">${out}<circle cx="160" cy="160" r="16" fill="#0c1410" stroke="#d4af6a" stroke-width="3"/></g></svg>`;
}

Views.wheel = function () {
    const st = WheelState.get();
    const ready = DATA.quran && DATA.tafsir && DATA.stories;
    const sp = st.spins[st.spins.length - 1];
    const slot = sp ? WHEEL_SLOTS[sp.slot - 1] : null;
    const dua = Math.round(WHEEL_DUA_SHARE * 100);
    let res = '';
    if (sp) {
        let body = '';
        if (slot.kind === 'dhikr') {
            body = `<p class="wheel-line">${esc(slot.phrase)}</p>
                <button class="wheel-count" onclick="WheelState.tap()" ${sp.done ? 'disabled' : ''}>${ar(sp.cnt)} / ${ar(slot.n)}</button>`;
        } else if (slot.kind === 'ayah') {
            body = `<p class="fadl-text">﴿${esc(sp.p.text)}﴾</p><p class="fadl-src">${esc(sp.p.sura)} · آية ${ar(sp.p.n)}</p>${sp.p.tafsir ? `<p class="wheel-tafsir">${esc(sp.p.tafsir)}</p>` : ''}`;
        } else if (slot.kind === 'story') {
            const st0 = DATA.stories[sp.p.i] || DATA.stories[0];
            body = `<p class="fadl-src">${esc(st0.s)} · ${esc(st0.t)}</p><p class="wheel-story">${esc(st0.x)}</p><p class="wheel-lesson">💡 العبرة: ${esc(st0.l)}</p><p class="note">قصة ${ar(((store.get('hasanat.stories.seen.v2.' + DATA.stories.length, []).length - 1) % DATA.stories.length) + 1)} من ${ar(DATA.stories.length)} — مش هتتكرر قبل ما تخلّص كل القصص.</p>`;
        } else if (slot.kind === 'secret') {
            body = `<p class="wheel-line">اعمل حسنة سرية النهارده ومتقولش لحد عليها. التطبيق هيسجّلها من غير ما يسألك هي إيه، هي بينك وبين ربنا.</p>`;
        } else if (slot.kind === 'dua') {
            body = `<p class="wheel-line">ارفع إيدك دلوقتي وادعي لأخوك عمر بالهداية والتوفيق والثبات، ولو دقيقة. ربنا يتقبل منك.</p>`;
        } else if (slot.kind === 'rare') {
            const [k, i] = sp.p.id.split(':'); const d = DATA.adhkar[k][parseInt(i, 10)];
            body = `<p class="fadl-src">${sp.p.isNew ? '💎 كنز جديد دخل مجموعتك' : '💎 كنز عندك قبل كده'}</p><p class="fadl-text">${esc(d.text)}</p><p class="wheel-tafsir">${esc(d.fadl)}</p><a class="mini-btn" href="#/treasures">🗝️ كنوز الأذكار</a>`;
        }
        const next = !sp.done ? '' : (st.spins.length < 2
            ? `<p class="note">اتسجلت ✓ واتسقت الحديقة وزادت مواظبتك 🔥</p><button class="mini-btn is-gold" id="wheel-again" onclick="WheelState.spin()">${wheelMark()} لفّة تانية اتفتحت</button>`
            : `<p class="note">اتسجلت ✓ واتسقت الحديقة وزادت مواظبتك 🔥 — كفاية النهارده، بكرة لفّة جديدة بإذن الله.</p>`);
        res = `<div class="wheel-result"><h2 class="h2">${wheelIcon(slot.id)} ${esc(slot.t)}</h2>${body}
            ${sp.done ? '' : `<button class="mini-btn is-gold" id="wheel-done" onclick="WheelState.done()">خلصتها ✓</button>`}${next}</div>`;
    }
    const canFirst = st.spins.length === 0;
    const spinBtn = canFirst
        ? `<button class="mini-btn is-gold wheel-spin" id="wheel-spin" onclick="WheelState.spin()" ${ready ? '' : 'disabled'}>${ready ? wheelMark() + ' لفّة النهارده (ببلاش)' : 'لحظة بيجهّز…'}</button>`
        : (!sp.done && st.spins.length === 1 ? `<p class="note">خلّص حسنتك الأول وبعدها تتفتحلك لفّة تانية 🔒</p>` : '');
    return `<div class="app">${topbar('عجلة الحسنات')}<div class="view"><div class="panel wheel-panel">
        <h2 class="h2">${wheelMark()} عجلة الحسنات</h2>
        <div class="wheel-box"><div class="wheel-pointer">▼</div>${wheelSvg(st)}</div>
        <p class="note">لفّة ببلاش كل يوم، ولفّة تانية بعد ما تخلّص حسنتك. الخانات الأوسع فرصتها أكبر: «ادعي لعمر» ${ar(25)}٪ و«قصة في دقيقة» ${ar(20)}٪ و«حسنة سرية» ${ar(15)}٪ والباقي ${ar(8)}٪ لكل خانة.</p>
        ${spinBtn}${res}
    </div></div></div>`;
};

Views.treasures = function () {
    const owned = store.get('hasanat.treasures.v1', []);
    let total = 0; ['morning', 'evening', 'ruqyah'].forEach((k) => DATA.adhkar[k].forEach((d) => { if (d.fadl) total++; }));
    const cards = owned.map((id) => { const [k, i] = id.split(':'); const d = DATA.adhkar[k][parseInt(i, 10)]; return d ? `<div class="treasure"><p class="fadl-text">${esc(d.text)}</p><p class="wheel-tafsir">${esc(d.fadl)}</p></div>` : ''; }).join('');
    return `<div class="app">${topbar('كنوز الأذكار')}<div class="view"><div class="panel">
        <h2 class="h2">🗝️ كنوز الأذكار</h2>
        <p class="note">عندك ${ar(owned.length)} من ${ar(total)} كنز. بتتفتح من خانة «نادرة» في العجلة.</p>
        ${cards || '<p class="note">لسه مفيش كنوز. لفّ العجلة وجرّب حظك 💎</p>'}
    </div></div></div>`;
};

/* ---------- updates ----------
   A device only moves to a new build when its service worker is replaced and the page reloads.
   Three things make that happen without the user clearing anything:
   1. the worker is registered under a versioned script URL, so a device stuck behind an older
      worker still registers a brand-new script that installs and takes over;
   2. the page re-checks on every return to the foreground, not only on a cold start;
   3. a new worker that installs while an old one is in charge is told to skip waiting, and the
      page reloads once when the new worker claims it.
   The home screen also shows the build and offers a manual reset (Updater.force) that clears the
   app's caches only — progress lives in localStorage and the downloaded audio cache is kept. */
const Updater = (() => {
    let reg = null, hadCtl = false, last = 0, done = false;
    const note = (t) => {
        let el = document.getElementById('upd-note');
        if (!el) { el = document.createElement('div'); el.id = 'upd-note'; document.body.appendChild(el); }
        el.textContent = t; el.classList.add('on');
        clearTimeout(note.t); note.t = setTimeout(() => el.classList.remove('on'), 2800);
    };
    const reloadOnce = () => {
        if (done) return; done = true;
        try {
            const t = +(sessionStorage.getItem('sadqa-reload-at') || 0);
            if (Date.now() - t < 15000) return; // just reloaded: never loop
            sessionStorage.setItem('sadqa-reload-at', String(Date.now()));
        } catch (_) {}
        location.reload();
    };
    const check = async (force) => {
        if (!reg) return;
        const now = Date.now();
        if (!force && now - last < 10 * 60 * 1000) return;
        last = now;
        try { await reg.update(); } catch (_) {}
    };
    const init = async () => {
        if (!('serviceWorker' in navigator)) return;
        hadCtl = !!navigator.serviceWorker.controller;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (navigator.serviceWorker.controller && hadCtl) reloadOnce();
        });
        try {
            reg = await navigator.serviceWorker.register('sw.js?v=' + APP_V, { updateViaCache: 'none' });
            reg.addEventListener('updatefound', () => {
                const nw = reg.installing;
                if (!nw) return;
                nw.addEventListener('statechange', () => {
                    if (nw.state === 'installed' && navigator.serviceWorker.controller) nw.postMessage({ type: 'SKIP_WAITING' });
                });
            });
            check(true);
            document.addEventListener('visibilitychange', () => { if (!document.hidden) check(false); });
            window.addEventListener('online', () => check(false));
        } catch (e) { console.warn('SW failed', e); }
    };
    const force = async () => {
        note('بنجهز التحديث…');
        try {
            const regs = await navigator.serviceWorker.getRegistrations();
            const r = reg || regs[0];
            if (r) { try { await r.update(); } catch (_) {} }
            const keys = await caches.keys();
            await Promise.all(keys.filter((k) => k !== 'hasanat-audio-v1').map((k) => caches.delete(k)));
            // refill the offline shell we just deleted, so the app still opens without internet
            const w = (r && (r.active || r.waiting || r.installing)) || navigator.serviceWorker.controller;
            if (w) w.postMessage({ type: 'REFRESH' });
            await new Promise((res) => setTimeout(res, 1500));
        } catch (_) {}
        location.href = location.pathname + '?u=' + Date.now() + (location.hash || '');
    };
    return { init, check, force, version: APP_V };
})();
window.Updater = Updater;

/* ---------- boot ---------- */
(async function boot() {
    Player.init();
    await loadCore();
    Streaks.recover();
    let lastBeforeOpen = AppStreak.get();
    AppStreak.open();
    if (!document.hidden) {
        OpenMilestones.recover(lastBeforeOpen);
        OpenMilestones.track();
    }
    /* the app can sit open in the background overnight: coming back on a later day counts that day too */
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) return;
        const saved = AppStreak.get();
        const newDay = !DayKey.same(saved.lastDay, DayKey.today());
        if (newDay) { lastBeforeOpen = saved; AppStreak.open(); }
        OpenMilestones.recover(lastBeforeOpen);
        OpenMilestones.track();
        OpenMilestones.banner();
        if (!newDay) {
            const sameDayNum = document.querySelector('.open-streak-num');
            if (sameDayNum) sameDayNum.textContent = ar(AppStreak.live());
            OpenMilestones.show();
            return;
        }
        const num = document.querySelector('.open-streak-num');
        if (num) num.textContent = ar(AppStreak.live());
        const [v] = route();
        if (v === '' || v === 'garden' || v === 'challenge') render();
        OpenMilestones.show();
    });
    const m = MoodState.today();
    if (m) document.documentElement.dataset.mood = m;
    if (!m && !location.hash) location.hash = '#/mood';
    render();
    OpenMilestones.banner();
    OpenMilestones.show();
    let milestoneDay = DayKey.today();
    // Expire the previous badge even when the app stays in the foreground all night.
    setInterval(() => {
        const day = DayKey.today();
        if (day === milestoneDay) return;
        milestoneDay = day;
        OpenMilestones.banner();
    }, 1000);
    // big data (~7.6 MB) waits until the first screen is idle, or until the user leaves home
    let bigStarted = false; const startBig = () => { if (bigStarted) return; bigStarted = true; loadBig().catch(() => {}); };
    window.addEventListener('hashchange', startBig, { once: true });
    setTimeout(startBig, 7000);
    if (!['', '#/', '#/mood', '#/wheel', '#/home'].includes(location.hash)) startBig();
    else window.addEventListener('hashchange', () => { if (!['#/mood', '#/wheel', '#/', ''].includes(location.hash)) startBig(); });
    Updater.init();
    // background audio queue: starts on its own after first load, resumable
    setTimeout(() => AudioLib.pump(), 20000);
    window.addEventListener('online', () => { if (!AudioLib.state.paused) AudioLib.pump(); });
})();
