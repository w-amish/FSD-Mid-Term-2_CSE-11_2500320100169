const get = id => document.getElementById(id);
const form = get('editor');
const list = get('records');
const page = new URLSearchParams(location.search).get('module');
const customers = page === 'customers';
const bookings = page === 'bookings';
const entity = bookings ? 'booking' : customers ? 'customer' : 'room';
const collection = entity + 's';
const createTitle = bookings ? 'Create booking' : customers ? 'Register customer' : 'Add room';
form.prepend(get(entity + 'Fields').content.cloneNode(true));
get(collection + 'Link').setAttribute('aria-current', 'page');
get('filter').hidden = customers;
if (bookings) {
  get('heading').textContent = 'Booking management';
  get('listTitle').textContent = 'Bookings';
  list.textContent = 'Loading bookings…';
  get('filter').setAttribute('aria-label', 'Filter by customer');
  get('filter').replaceChildren(new Option('All customers', ''));
} else if (customers) {
  get('heading').textContent = 'Customer management';
  get('listTitle').textContent = 'Customers';
  list.textContent = 'Loading customers…';
}
const feedback = get('feedback');
let editing = null;
let records = [];

async function request(path = '', method = 'GET', data, resource = collection) {
  const response = await fetch('/api/' + resource + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function element(tag, text, className = '') {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function customerDetails(card, customer) {
  const top = element('div', '', 'row');
  top.append(element('h4', customer.customerName), element('span', customer.idProofType, 'badge'));
  card.append(top, element('p', customer.email), element('p', customer.phone),
    element('p', customer.address, 'muted address'));
}

function roomDetails(card, room) {
  const top = element('div', '', 'row');
  top.append(element('h4', 'Room ' + room.roomNumber),
    element('span', room.status, 'badge ' + room.status));
  const rate = room.pricePerNight.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const details = element('p', room.roomType + ' · ₹' + rate + ' / night · ' +
    room.capacity + (room.capacity === 1 ? ' guest' : ' guests'));
  card.append(top, details);
  if (room.amenities.length) card.append(element('p', room.amenities.join(', '), 'muted'));
}

function money(amount) {
  return '₹' + amount.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

async function setupBookings() {
  const fields = form.elements;
  get('save').disabled = true;
  try {
    const [people, rooms] = await Promise.all([
      request('', 'GET', undefined, 'customers'), request('', 'GET', undefined, 'rooms')
    ]);
    for (const person of people) {
      const label = person.customerName + ' · ' + person.email;
      fields.customerId.add(new Option(label, person._id));
      get('filter').add(new Option(label, person._id));
    }
    const available = rooms.filter(room => room.status === 'Available');
    for (const room of available) {
      fields.roomId.add(new Option('Room ' + room.roomNumber + ' · ' + room.roomType +
        ' · ' + money(room.pricePerNight) + '/night · Max ' + room.capacity, room._id));
    }
    if (!people.length || !available.length) {
      feedback.textContent = 'Register a customer and add an available room before booking.';
      return;
    }
    form.oninput = () => {
      const room = available.find(item => item._id === fields.roomId.value);
      fields.numberOfGuests.max = room ? room.capacity : '';
      const start = fields.checkInDate.valueAsNumber;
      const nights = (fields.checkOutDate.valueAsNumber - start) / 86400000;
      fields.checkOutDate.min = Number.isFinite(start)
        ? new Date(start + 86400000).toISOString().slice(0, 10) : '';
      get('quote').textContent = room && nights > 0
        ? nights + (nights === 1 ? ' night' : ' nights') + ' · Total ' + money(nights * room.pricePerNight) : '';
    };
    get('save').disabled = false;
  } catch (error) {
    feedback.textContent = error.message;
  }
}

function bookingCard(booking) {
  const card = element('article', '');
  const top = element('div', '', 'row');
  top.append(element('h4', booking.customerId?.customerName || 'Deleted customer'),
    element('span', booking.bookingStatus, 'badge ' + booking.bookingStatus));
  const room = booking.roomId ? 'Room ' + booking.roomId.roomNumber : 'Deleted room';
  const guests = booking.numberOfGuests + (booking.numberOfGuests === 1 ? ' guest' : ' guests');
  const bottom = element('div', '', 'row');
  bottom.append(element('small', 'Booked ' + new Date(booking.bookingDate).toLocaleDateString('en-GB')));
  if (booking.bookingStatus === 'Confirmed') {
    const cancel = element('button', 'Cancel booking', 'danger');
    cancel.onclick = async () => {
      if (!confirm('Cancel this booking for ' + room + '?')) return;
      try {
        await request('/' + booking._id + '/cancel', 'PUT');
        await loadRecords();
      } catch (error) {
        alert(error.message);
      }
    };
    bottom.append(cancel);
  }
  card.append(top, element('p', room + ' · ' + guests + ' · ' + money(booking.totalAmount)),
    element('p', booking.checkInDate.slice(0, 10) + ' → ' + booking.checkOutDate.slice(0, 10), 'muted'), bottom);
  return card;
}

function render() {
  const filter = get('filter').value;
  const visible = bookings ? records : records.filter(room => !filter || room.status === filter);
  get('count').textContent = visible.length;
  list.replaceChildren();
  if (!records.length) {
    list.append(get(entity + 'Empty').content.cloneNode(true));
    return;
  }
  if (!visible.length) {
    list.append(element('p', 'No rooms match this status.', 'empty'));
  }
  for (const record of visible) {
    if (bookings) {
      list.append(bookingCard(record));
      continue;
    }
    const card = element('article', '');
    if (customers) customerDetails(card, record);
    else roomDetails(card, record);
    const bottom = element('div', '', 'row');
    const edit = element('button', 'Edit');
    edit.onclick = () => editRecord(record._id);
    const remove = element('button', 'Delete', 'danger');
    remove.onclick = () => deleteRecord(record);
    bottom.append(element('small', (customers ? 'Registered ' : 'Added ') + new Date(record.createdAt).toLocaleDateString('en-GB')), edit, remove);
    card.append(bottom);
    list.append(card);
  }
}

async function loadRecords() {
  try {
    const customerId = get('filter').value;
    const result = await request(bookings && customerId ? '/customer/' + customerId : '');
    if (bookings && customerId !== get('filter').value) return;
    records = result;
    render();
  } catch (error) {
    list.textContent = 'Could not load ' + collection + '. ' + error.message;
  }
}

function resetEditor() {
  editing = null;
  form.reset();
  if (bookings && form.oninput) form.oninput();
  get('formTitle').textContent = createTitle;
  get('save').textContent = '＋ ' + createTitle;
  get('cancel').hidden = true;
  feedback.textContent = '';
}

async function editRecord(id) {
  try {
    const record = await request('/' + id);
    editing = id;
    for (const field of new FormData(form).keys()) {
      const value = record[field];
      form.elements[field].value = Array.isArray(value) ? value.join(', ') : value;
    }
    get('formTitle').textContent = 'Edit ' + entity;
    get('save').textContent = 'Save changes';
    get('cancel').hidden = false;
    feedback.textContent = '';
    form.querySelector("input").focus();
  } catch (error) {
    alert(error.message);
  }
}

async function deleteRecord(record) {
  const label = customers ? record.customerName : 'room ' + record.roomNumber;
  if (!confirm('Delete ' + label + '?')) return;
  try {
    await request('/' + record._id, 'DELETE');
    if (editing === record._id) resetEditor();
    await loadRecords();
  } catch (error) {
    alert(error.message);
  }
}

form.onsubmit = async event => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  if (bookings) {
    data.numberOfGuests = Number(data.numberOfGuests);
  } else if (!customers) {
    data.amenities = data.amenities.split(',').map(item => item.trim()).filter(Boolean);
    data.capacity = Number(data.capacity);
    data.pricePerNight = Number(data.pricePerNight);
  }
  get('save').disabled = true;
  try {
    await request(editing ? '/' + editing : '', editing ? 'PUT' : 'POST', data);
    resetEditor();
    get('filter').value = '';
    await loadRecords();
  } catch (error) {
    feedback.textContent = error.message;
  } finally {
    get('save').disabled = false;
  }
};

get('cancel').onclick = resetEditor;
get('filter').onchange = bookings ? loadRecords : render;
resetEditor();
if (bookings) setupBookings();
loadRecords();
