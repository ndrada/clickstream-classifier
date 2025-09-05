const out = document.getElementById("out"); 
const list = document.getElementById("list");
const API = 'http://localhost:3000';

//send request to backend to generate click event
async function generate(pattern){
    try{
        const res = await fetch(
            `${API}/api/generate?pattern=${encodeURIComponent(pattern)}`, {
            method: 'POST' }
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);

        await res.json();
        await refreshAll();
    } catch (e) {
        console.error(e);
    }
}

const normalize = (e) => ({
    id: e.id,
    adId: e.ad_id,
    classification: e.classification,
    createdAt: e.created_at,
    domain: e.domain,
    userAgent: e.user_agent,
    browser: e.browser,
    ip: e.ip,
    country: e.country,
    clicks: e.clicks,
    clickCount: Array.isArray(e.clicks) ? e.clicks.length : 0
});

//charts
let donutChart, realChart, fakeChart, rateChart;

function makeOrUpdateChart(chartRef, ctx, kind, labels, datasetLabel, data, opts = {}){
    if(!chartRef.value){
        chartRef.value = new Chart(ctx, {
            type: kind,
            data: {
                labels,
                datasets: [{ label: datasetLabel, data}]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                layout: { padding: 0},
                scales: (kind !== 'doughnut') ? {
                    x: { ticks: { autoSkip: true, maxTicksLimit: 8 }},
                    y: opts.yPercent
                        ? { suggestedMin: 0, suggestedMax: 100, ticks: { callback: v => `${v}%` } }
                        : { beginAtZero: true }
                } : undefined
            }
        });
    } else {
        chartRef.value.data.labels = labels;
        chartRef.value.data.datasets[0].data = data;
        chartRef.value.update('none');
    }
}

//fetch events & draw totals
async function refreshEventsAndTotals() {
    try {
        const res = await fetch(`${API}/api/events`);
        if(!res.ok) throw new Error(`HTTPS ${res.status}`);
        const data = await res.json();

        //debug list
        const recent = data.events.slice(0, 10).map(normalize);
        list.textContent = JSON.stringify(recent, null, 2);

        //table fill
        fillUsersTable(data.events.map(normalize));

        //totals donut (all events returned)
        drawTotalsDonut(data.events);
    } catch (err) {
        console.error(err);
        list.textContent = "I can't load events right now :( check out the console";
    }
}

//click handlers attched to buttons
document.getElementById('humanBtn').onclick = () => generate('human');
document.getElementById('botBtn').onclick = () => generate('bot');

function drawTotalsDonut(events) {
    const botCount = events.filter(e => e.classification === "bot").length;
    const humanCount = events.filter(e => e.classification === "human").length;

    const canvas = document.getElementById('eventsChart');
    if(!canvas) return; //guard
    const ctx = canvas.getContext('2d');

    if (!donutChart) donutChart = { value: null};
    makeOrUpdateChart(donutChart, ctx, 'doughnut', ['Human', 'Bot'], 'Events', [humanCount, botCount]);
}

//fetch metrics & draw charts
async function refreshMetrics(){
    const res = await fetch(`${API}/api/metrics`);
    if(!res.ok) throw new Error(`HTTP ${res.status}`);
    const { metrics } = await res.json();

    const labels = metrics.map(m => ('' + m.day).slice(0, 10));
    const humans = metrics.map(m => m.human);
    const bots = metrics.map(m => m.bot);
    const ratesPct = metrics.map(m => +(m.fakeRate * 100).toFixed(1));

    //real/day
    {
        const canvas = document.getElementById('realChart');
        if (canvas) {
            const ctx = canvas.getContext('2d');
            if(!realChart) realChart = { value: null };
            makeOrUpdateChart(realChart, ctx, 'line', labels, 'Real Users/day', humans);
        }
    }

    //fake/day 
    {
        const canvas = document.getElementById('fakeChart');
        if (canvas) {
            const ctx = canvas.getContext('2d');
            if(!fakeChart) fakeChart = { value: null };
            makeOrUpdateChart(fakeChart, ctx, 'line', labels, 'Fake Users/day', bots);
        }
    }

    //rate/day
    {
        const canvas = document.getElementById('rateChart');
        if(canvas) {
            const ctx = canvas.getContext('2d');
            if(!rateChart) rateChart = { value: null };
            makeOrUpdateChart(rateChart, ctx, 'line', labels, 'Fake User Rate (%)', ratesPct, { yPercent: true });
        }
    }
}

function fillUsersTable(rows) {
    const tbody = document.querySelector('#usersTable tbody');
    if(!tbody) return;
    tbody.innerHTML = '';
    rows.forEach(r => {
        const tr = document.createElement('tr');
        const cells = [
            r.adId, r.domain, r.userAgent, r.browser, r.ip, r.country, r.classification, r.createdAt, String(r.clickCount)
        ];
        cells.forEach(val => {
            const td = document.createElement('td');
            td.textContent = val ?? '';
            tr.appendChild(td);
        });
        tbody.appendChild(tr);
    });
}

async function refreshAll() {
    await Promise.all([refreshEventsAndTotals(), refreshMetrics()]);
}

const debugToggle = document.getElementById("debugToggle");
const debugBlock = document.getElementById("debugBlock");

debugToggle?.addEventListener('change', (e) => {
    if(!debugBlock) return;
    debugBlock.classList.toggle('hidden', !e.target.checked);
});

refreshAll();

