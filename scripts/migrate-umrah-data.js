const fs = require('fs');
const path = require('path');

const inputPath = process.argv[2];
const outputPath = process.argv[3];

if (!inputPath || !outputPath) {
  console.error('Usage: node scripts/migrate-umrah-data.js <backup.json> <output.json>');
  process.exit(1);
}

function readJson(filePath) {
  const text = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
  return JSON.parse(text);
}

function writeJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function bookingKeyFromId(id) {
  const raw = String(id || '').trim();
  if (!raw) return `booking-${Date.now()}`;
  return raw.replace(/[.#$\/\[\]]/g, (ch) =>
    `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`
  );
}

function normalizeCity(city) {
  const value = String(city || '').toLowerCase();
  if (value === 'madinah' || value === 'medina') return 'Madinah';
  return 'Makkah';
}

function normalizeLeg(leg = {}) {
  const hotelName = leg.hotel || leg.hotelName || 'Other';
  return {
    ...leg,
    city: normalizeCity(leg.city),
    hotel: hotelName || 'Other',
    customHotel: leg.customHotel || (hotelName === 'Other' ? '' : hotelName),
    checkIn: leg.checkIn || leg.checkin || '',
    checkOut: leg.checkOut || leg.checkout || '',
    rooms: Number(leg.rooms || 1),
    buyPrice: Number(leg.buyPrice ?? leg.buy ?? 0),
    sellPrice: Number(leg.sellPrice ?? leg.sell ?? 0),
    extraCost: Number(leg.extraCost ?? leg.extra ?? 0),
    nights: Number(leg.nights || 0),
    profit: Number(leg.profit || 0)
  };
}

function normalizeBooking(booking = {}, key = '', username = '') {
  const bookingId = String(booking.bookingId || booking.bookingNumber || key || '').trim();
  const createdAt = booking.createdAt || booking.savedAt || new Date().toISOString();
  const legs = Array.isArray(booking.legs) ? booking.legs.map(normalizeLeg) : [];
  const totalProfit = Number(
    booking.totalProfit ?? legs.reduce((sum, leg) => sum + Number(leg.profit || 0), 0)
  );

  return {
    ...booking,
    bookingKey: booking.bookingKey || key || bookingKeyFromId(bookingId),
    bookingId,
    bookingNumber: booking.bookingNumber || bookingId,
    clientName: booking.clientName ?? booking.client ?? '',
    client: booking.client ?? booking.clientName ?? '',
    date: booking.date || (createdAt ? createdAt.slice(0, 10) : ''),
    createdAt,
    savedAt: booking.savedAt || createdAt,
    user: booking.user || username,
    legs,
    totalProfit
  };
}

function normalizeBookingCollection(collection, username) {
  const entries = Array.isArray(collection)
    ? collection.map((booking, index) => [
        booking?.bookingKey || bookingKeyFromId(booking?.bookingId || booking?.bookingNumber || index),
        booking
      ])
    : Object.entries(collection || {});

  const out = {};
  const collisions = [];

  for (const [rawKey, booking] of entries) {
    if (!booking) continue;
    const baseKey = bookingKeyFromId(booking.bookingId || booking.bookingNumber || rawKey);
    let key = baseKey;
    let suffix = 2;
    while (Object.prototype.hasOwnProperty.call(out, key)) {
      key = `${baseKey}--${suffix++}`;
      collisions.push({ username, bookingId: booking.bookingId || booking.bookingNumber || rawKey, key });
    }
    out[key] = normalizeBooking(booking, key, username);
  }

  return { bookings: out, collisions };
}

const root = readJson(inputPath);
const migrated = {
  ...root,
  users: root.users || {},
  bookings: {}
};

const summary = {
  users: Object.keys(migrated.users).length,
  bookingOwners: 0,
  bookingCount: 0,
  collisions: []
};

for (const [username, collection] of Object.entries(root.bookings || {})) {
  const result = normalizeBookingCollection(collection, username);
  migrated.bookings[username] = result.bookings;
  summary.bookingOwners += 1;
  summary.bookingCount += Object.keys(result.bookings).length;
  summary.collisions.push(...result.collisions);
}

writeJson(outputPath, migrated);
console.log(JSON.stringify({ outputPath, ...summary }, null, 2));
