export function bogotaToday() {
    const parts = new Intl.DateTimeFormat('en', {
        timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date());
    return ['year', 'month', 'day'].map(type => parts.find(p => p.type === type).value).join('-');
}

const initialMonth = bogotaToday().slice(0, 7);

export function selectedMonth() {
    const requested = new URLSearchParams(window.location?.search).get('month');
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) ? requested : initialMonth;
}

export function monthOffset(month, offset) {
    const date = new Date(month + '-01T12:00:00Z');
    date.setUTCMonth(date.getUTCMonth() + offset);
    return date.toISOString().slice(0, 7);
}

export function openMonth(month) {
    const url = new URL(window.location.href);
    url.searchParams.set('month', month);
    url.hash = 'home';
    window.location.assign(url);
}

export function refreshDefaultMonth() {
    if (!document.hidden && !new URLSearchParams(window.location.search).has('month')
        && initialMonth !== bogotaToday().slice(0, 7)) window.location.reload();
}
