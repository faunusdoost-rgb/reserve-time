const form = document.querySelector('#booking');
const { date, start } = form.elements;
const button = form.querySelector('button');
const status = document.querySelector('#status');
const dateLabel = new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: 'UTC' });
const timeLabel = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short'
});
let days = {};
let loadNumber = 0;

function message(text, error = false) {
  status.textContent = text;
  status.classList.toggle('error', error);
}

function updateTimes(preferred = '') {
  const times = days[date.value] || [];
  const placeholder = !date.value ? 'Choose a date' : times.length ? 'Choose a time' : 'No times available';
  start.replaceChildren(new Option(placeholder, ''));
  for (const time of times) start.add(new Option(timeLabel.format(new Date(time)), time));
  if (times.includes(preferred)) start.value = preferred;
  start.disabled = !times.length;
  button.disabled = !start.value;
}

async function loadTimes(preferredDate = '', preferredTime = '') {
  const currentLoad = ++loadNumber;
  date.disabled = start.disabled = button.disabled = true;
  date.replaceChildren(new Option('Loading dates…', ''));
  start.replaceChildren(new Option('Choose a date', ''));
  try {
    const response = await fetch('/api/availability?host=' + form.elements.host.value);
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    if (currentLoad !== loadNumber) return;
    document.querySelector('#preview').hidden = !result.preview;
    days = result.days;
    const dates = Object.keys(days);
    date.replaceChildren(new Option(dates.length ? 'Choose a date' : 'No dates available', ''));
    for (const day of dates) date.add(new Option(dateLabel.format(new Date(day)), day));
    date.disabled = !dates.length;
    if (dates.length) date.value = dates.includes(preferredDate) ? preferredDate : dates[0];
    updateTimes(preferredTime);
  } catch {
    if (currentLoad !== loadNumber) return;
    date.replaceChildren(new Option('Dates unavailable', ''));
    if (!status.textContent) message('Could not load dates. Refresh the page to try again.', true);
  }
}

form.addEventListener('change', event => {
  if (event.target.name === 'host') {
    message('');
    loadTimes();
  }
  if (event.target === date) updateTimes();
  if (event.target === start) button.disabled = !start.value;
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  const locked = [...form.querySelectorAll('input, select, textarea, button')].filter(field => !field.disabled);
  for (const field of locked) field.disabled = true;
  message('Saving your reservation…');
  let refresh = false;
  try {
    const response = await fetch('/api/reservations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
    const result = await response.json();
    if (!response.ok) {
      refresh = response.status === 409;
      throw new Error(result.error);
    }
    const appointment = new Intl.DateTimeFormat('en-US', {
      dateStyle: 'full', timeStyle: 'short', timeZone: 'America/New_York'
    }).format(new Date(data.start));
    const emailFailed = result.emailEnabled && !result.notified;
    const emailStatus = result.preview ? 'Preview only. No email was sent.' :
      result.notified ? 'The selected host or hosts were emailed the details.' :
      emailFailed ? 'Email delivery could not be confirmed. Submit the same details again to retry the notification.' :
      'Automatic emails are turned off.';
    message('Reserved with ' + result.host + ' on ' + appointment + ' Eastern Time. ' + emailStatus,
      emailFailed);
    if (!emailFailed) form.elements.details.value = '';
    refresh = !emailFailed;
  } catch (error) {
    message(error instanceof TypeError ? 'Connection interrupted. Submit again to check your reservation.' : error.message, true);
  } finally {
    for (const field of locked) field.disabled = false;
    if (refresh) loadTimes(data.date);
    status.focus();
  }
});

loadTimes();
