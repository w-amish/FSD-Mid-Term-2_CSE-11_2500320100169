const express = require('express');
const mongoose = require('mongoose');
const path = require('node:path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, '../frontend')));

const roomSchema = new mongoose.Schema({
  roomNumber: { type: String, required: true, unique: true, trim: true, uppercase: true },
  roomType: { type: String, required: true, enum: ['Single', 'Double', 'Deluxe'] },
  pricePerNight: { type: Number, required: true, min: 0, validate: Number.isFinite },
  capacity: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  amenities: [{ type: String, trim: true, required: true }],
  status: { type: String, required: true, enum: ['Available', 'Maintenance'], default: 'Available' },
  createdAt: { type: Date, default: Date.now, immutable: true }
}, { versionKey: false });

const Room = mongoose.model('Room', roomSchema);

function roomFields(body) {
  const fields = ['roomNumber', 'roomType', 'pricePerNight', 'capacity', 'amenities', 'status'];
  return Object.fromEntries(fields.filter(key => Object.hasOwn(body, key)).map(key => [key, body[key]]));
}

app.use('/api/rooms', (req, res, next) => {
  if (['POST', 'PUT'].includes(req.method)) {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        ('amenities' in body && !Array.isArray(body.amenities))) {
      return res.status(400).json({ error: 'Send a room object with amenities as a list.' });
    }
    req.fields = roomFields(body);
    if (!Object.keys(req.fields).length) {
      return res.status(400).json({ error: 'Provide room details.' });
    }
  }
  next();
});

app.post('/api/rooms', async (req, res) => {
  res.status(201).json(await Room.create(req.fields));
});

app.get('/api/rooms', async (req, res) => {
  res.json(await Room.find().sort({ roomNumber: 1 }).collation({ locale: 'en', numericOrdering: true }));
});

function sendRoom(res, room) {
  if (!room) return res.status(404).json({ error: 'Room not found.' });
  res.json(room);
}

app.get('/api/rooms/:id', async (req, res) => {
  sendRoom(res, await Room.findById(req.params.id));
});

app.put('/api/rooms/:id', async (req, res) => {
  const room = await Room.findByIdAndUpdate(req.params.id, { $set: req.fields },
    { returnDocument: 'after', runValidators: true });
  sendRoom(res, room);
});

app.delete('/api/rooms/:id', async (req, res) => {
  sendRoom(res, await Room.findByIdAndDelete(req.params.id));
});

app.use((err, req, res, next) => {
  if (err.code === 11000) return res.status(409).json({ error: 'That room number already exists.' });
  if (err.name === 'CastError') return res.status(400).json({ error: 'Invalid room ID or field value.' });
  if (err.name === 'ValidationError' || err.status === 400) {
    return res.status(400).json({ error: 'Check the room fields and try again.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Unable to process the room request.' });
});

async function start() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/hotel_rooms');
  await Room.init();
  const port = process.env.PORT || 3000;
  app.listen(port, '127.0.0.1', () => console.log('Hotel Room Booking Management System at http://127.0.0.1:' + port));
}

start().catch(error => {
  console.error(error.message);
  process.exit(1);
});
