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

const customerSchema = new mongoose.Schema({
  customerName: { type: String, required: true, trim: true },
  email: { type: String, required: true, trim: true, match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
  phone: { type: String, required: true, trim: true, match: /^\+?[\d ()-]*\d[\d ()-]*$/ },
  address: { type: String, required: true, trim: true },
  idProofType: { type: String, required: true, enum: ['Aadhaar', 'Passport', 'Driving Licence'] },
  createdAt: { type: Date, default: Date.now, immutable: true }
}, { versionKey: false });

const Customer = mongoose.model('Customer', customerSchema);

const bookingSchema = new mongoose.Schema({
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
  roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Room', required: true },
  checkInDate: { type: Date, required: true },
  checkOutDate: { type: Date, required: true },
  numberOfGuests: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  totalAmount: { type: Number, required: true, min: 0, validate: Number.isFinite },
  bookingStatus: { type: String, enum: ['Confirmed', 'Cancelled'], default: 'Confirmed' },
  bookingDate: { type: Date, default: Date.now, immutable: true }
}, { versionKey: false });
bookingSchema.index({ roomId: 1, bookingStatus: 1, checkInDate: 1, checkOutDate: 1 });
const Booking = mongoose.model('Booking', bookingSchema);

// Keep availability checks and writes in order on this single local server.
let pending = Promise.resolve();
function inOrder(handler) {
  return (req, res) => {
    const result = pending.then(() => handler(req, res));
    pending = result.catch(() => {});
    return result;
  };
}

function registerRoutes(endpoint, Model, fields, sort) {
  const router = express.Router();
  const name = Model.modelName;
  app.use(endpoint, router);

  router.use((req, res, next) => {
    if (req.method !== 'POST' && req.method !== 'PUT') return next();
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Expected a JSON object.' });
    }
    if (Model === Room && 'amenities' in body && !Array.isArray(body.amenities)) {
      return res.status(400).json({ error: 'Send amenities as a list.' });
    }
    // Only accept editable fields. MongoDB and Mongoose manage _id and createdAt.
    req.fields = Object.fromEntries(fields.filter(key => Object.hasOwn(body, key))
      .map(key => [key, body[key]]));
    if (!Object.keys(req.fields).length) {
      return res.status(400).json({ error: 'Provide ' + name.toLowerCase() + ' details.' });
    }
    next();
  });

  function sendRecord(res, record) {
    if (!record) return res.status(404).json({ error: name + ' not found.' });
    res.json(record);
  }

  router.post('/', async (req, res) => {
    res.status(201).json(await Model.create(req.fields));
  });

  router.get('/', async (req, res) => {
    res.json(await Model.find().sort(sort).collation({ locale: 'en', numericOrdering: true }));
  });

  router.get('/:id', async (req, res) => {
    sendRecord(res, await Model.findById(req.params.id));
  });

  router.put('/:id', async (req, res) => {
    const record = await Model.findByIdAndUpdate(req.params.id, { $set: req.fields },
      { returnDocument: 'after', runValidators: true });
    sendRecord(res, record);
  });

  router.delete('/:id', inOrder(async (req, res) => {
    const key = Model === Room ? 'roomId' : 'customerId';
    if (await Booking.exists({ [key]: req.params.id, bookingStatus: 'Confirmed' })) {
      return res.status(409).json({ error: 'Cancel the linked bookings before deleting this record.' });
    }
    sendRecord(res, await Model.findByIdAndDelete(req.params.id));
  }));
}

registerRoutes('/api/rooms', Room,
  ['roomNumber', 'roomType', 'pricePerNight', 'capacity', 'amenities', 'status'], { roomNumber: 1 });
registerRoutes('/api/customers', Customer,
  ['customerName', 'email', 'phone', 'address', 'idProofType'], { customerName: 1 });

function stayDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value) ? date : null;
}

app.post('/api/bookings', inOrder(async (req, res) => {
  const { customerId, roomId, numberOfGuests } = req.body || {};
  if (![customerId, roomId].every(id => mongoose.isObjectIdOrHexString(id))) {
    return res.status(400).json({ error: 'Provide valid customer and room IDs.' });
  }
  const checkInDate = stayDate(req.body.checkInDate);
  const checkOutDate = stayDate(req.body.checkOutDate);
  if (!checkInDate || !checkOutDate || checkOutDate <= checkInDate) {
    return res.status(400).json({ error: 'Use YYYY-MM-DD dates with check-out after check-in.' });
  }
  const [customer, room] = await Promise.all([Customer.exists({ _id: customerId }), Room.findById(roomId)]);
  if (!customer || !room) return res.status(404).json({ error: 'Customer or room not found.' });
  if (!Number.isSafeInteger(numberOfGuests) || numberOfGuests < 1 || numberOfGuests > room.capacity) {
    return res.status(400).json({ error: 'Enter a guest count between 1 and ' + room.capacity + '.' });
  }
  if (room.status !== 'Available') return res.status(409).json({ error: 'Room is under maintenance.' });
  const overlap = await Booking.exists({
    roomId, bookingStatus: 'Confirmed',
    checkInDate: { $lt: checkOutDate }, checkOutDate: { $gt: checkInDate }
  });
  if (overlap) return res.status(409).json({ error: 'Room already booked for these dates.' });
  const nights = (checkOutDate - checkInDate) / 86400000;
  const totalAmount = Math.round(room.pricePerNight * nights * 100) / 100;
  res.status(201).json(await Booking.create({
    customerId, roomId, checkInDate, checkOutDate, numberOfGuests, totalAmount
  }));
}));

function bookingDetails(query) {
  return query.populate('customerId', 'customerName email').populate('roomId', 'roomNumber roomType');
}

app.get('/api/bookings', async (req, res) => {
  res.json(await bookingDetails(Booking.find().sort({ bookingDate: -1 })));
});

app.get('/api/bookings/customer/:customerId', async (req, res) => {
  const query = Booking.find({ customerId: req.params.customerId }).sort({ bookingDate: -1 });
  res.json(await bookingDetails(query));
});

app.get('/api/bookings/:id', async (req, res) => {
  const booking = await bookingDetails(Booking.findById(req.params.id));
  if (!booking) return res.status(404).json({ error: 'Booking not found.' });
  res.json(booking);
});

app.put('/api/bookings/:id/cancel', async (req, res) => {
  const booking = await Booking.findByIdAndUpdate(req.params.id,
    { bookingStatus: 'Cancelled' }, { returnDocument: 'after', runValidators: true });
  if (!booking) return res.status(404).json({ error: 'Booking not found.' });
  res.json(booking);
});

app.use((err, req, res, next) => {
  if (err.code === 11000) return res.status(409).json({ error: 'That room number already exists.' });
  if (err.name === 'CastError') return res.status(400).json({ error: 'Invalid ID or field value.' });
  if (err.name === 'ValidationError') {
    return res.status(400).json({ error: 'Check these fields — ' + Object.keys(err.errors).join(', ') });
  }
  if (err.status === 400) {
    return res.status(400).json({ error: 'Invalid JSON.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Unable to process the request.' });
});

async function start() {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/hotel_rooms');
  await Promise.all([Room.init(), Customer.init(), Booking.init()]);
  const port = process.env.PORT || 3000;
  app.listen(port, '127.0.0.1', error => {
    if (error) {
      console.error(error.message);
      process.exit(1);
    }
    console.log('Hotel Room Booking Management System at http://127.0.0.1:' + port);
  });
}

start().catch(error => {
  console.error(error.message);
  process.exit(1);
});
