const get = id => document.getElementById(id);
const form = get('editor');
const list = get('rooms');
const feedback = get('feedback');
let editing = null;
let rooms = [];

async function request(path = '', method = 'GET', data) {
  const response = await fetch('/api/rooms' + path, {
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

function render() {
  const filter = get('filter').value;
  const visible = rooms.filter(room => !filter || room.status === filter);
  get('count').textContent = visible.length;
  list.replaceChildren();
  if (!rooms.length) {
    list.append(get('empty').content.cloneNode(true));
    return;
  }
  if (!visible.length) {
    list.append(element('p', 'No rooms match this status.', 'empty'));
  }
  for (const room of visible) {
    const card = element('article', '');
    const top = element('div', '', 'row');
    top.append(element('h4', 'Room ' + room.roomNumber),
      element('span', room.status, 'badge ' + room.status));
    const rate = room.pricePerNight.toLocaleString('en-IN', { maximumFractionDigits: 2 });
    const details = element('p', room.roomType + ' · ₹' + rate + ' / night · ' +
      room.capacity + (room.capacity === 1 ? ' guest' : ' guests'));
    card.append(top, details);
    if (room.amenities.length) card.append(element('p', room.amenities.join(', '), 'muted'));
    const bottom = element('div', '', 'row');
    const edit = element('button', 'Edit');
    edit.onclick = () => editRoom(room._id);
    const remove = element('button', 'Delete', 'danger');
    remove.onclick = () => deleteRoom(room);
    bottom.append(element('small', 'Added ' + new Date(room.createdAt).toLocaleDateString('en-GB')), edit, remove);
    card.append(bottom);
    list.append(card);
  }
}

async function loadRooms() {
  try {
    rooms = await request();
    render();
  } catch (error) {
    list.textContent = 'Could not load rooms. ' + error.message;
  }
}

function resetEditor() {
  editing = null;
  form.reset();
  get('formTitle').textContent = 'Add room';
  get('save').textContent = '＋ Add room';
  get('cancel').hidden = true;
  feedback.textContent = '';
}

async function editRoom(id) {
  try {
    const room = await request('/' + id);
    editing = id;
    for (const field of ['roomNumber', 'roomType', 'pricePerNight', 'capacity', 'status']) {
      form.elements[field].value = room[field];
    }
    form.elements.amenities.value = room.amenities.join(', ');
    get('formTitle').textContent = 'Edit room';
    get('save').textContent = 'Save changes';
    get('cancel').hidden = false;
    feedback.textContent = '';
    form.elements.roomNumber.focus();
  } catch (error) {
    alert(error.message);
  }
}

async function deleteRoom(room) {
  if (!confirm('Delete room ' + room.roomNumber + '?')) return;
  try {
    await request('/' + room._id, 'DELETE');
    if (editing === room._id) resetEditor();
    await loadRooms();
  } catch (error) {
    alert(error.message);
  }
}

form.onsubmit = async event => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(form));
  data.amenities = data.amenities.split(',').map(item => item.trim()).filter(Boolean);
  data.capacity = Number(data.capacity);
  data.pricePerNight = Number(data.pricePerNight);
  get('save').disabled = true;
  try {
    await request(editing ? '/' + editing : '', editing ? 'PUT' : 'POST', data);
    resetEditor();
    get('filter').value = '';
    await loadRooms();
  } catch (error) {
    feedback.textContent = error.message;
  } finally {
    get('save').disabled = false;
  }
};

get('cancel').onclick = resetEditor;
get('filter').onchange = render;
loadRooms();
