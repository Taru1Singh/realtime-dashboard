/**
 * Minimal Real-Time Analytics Server
 * - WebSocket ingestion (socket.io) with REST fallback
 * - Rolling windows (1s/5s/60s) computed in-memory and persisted to MongoDB
 * - JWT auth for REST and sockets (for demo use a simple secret)
 * - Basic backpressure: max payload size and per-socket rate limiting
 */
const express = require('express');
const http = require('http');
const cors = require('cors');
const bodyParser = require('body-parser');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');
const helmet = require('helmet');
const socketio = require('socket.io');



  const config = {
  PORT: process.env.PORT || 4000,
  MONGO_URI: process.env.MONGO_URI || 'mongodb://localhost:27017/rt_analytics',
  JWT_SECRET: process.env.JWT_SECRET || 'demo-secret',
  MAX_PAYLOAD_BYTES: 32 * 1024, // 32 KB
  RATE_LIMIT_PER_SEC: 50 // events per second per client
};

mongoose.connect(config.MONGO_URI, { useNewUrlParser: true, useUnifiedTopology: true })
  .then(() => console.log('✅ Mongo connected'))
  .catch(err => console.error('❌ Mongo err', err));

// Schemas
const eventSchema = new mongoose.Schema({
  eventId: { type: String, required: true, index: true },
  timestamp: { type: Date, required: true, index: true },
  userId: String,
  sessionId: String,
  route: String,
  action: String,
  metadata: mongoose.Schema.Types.Mixed
}, { strict: false });
eventSchema.index({ timestamp: 1 });
const Event = mongoose.model('Event', eventSchema);

const aggSchema = new mongoose.Schema({
  window: String, // '1s','5s','60s'
  ts: Date,
  counts: mongoose.Schema.Types.Mixed
}, { strict: false });
const Aggregate = mongoose.model('Aggregate', aggSchema);

// In-memory rolling windows
const windows = {
  '1s': { size: 1000, buckets: new Map() },
  '5s': { size: 5000, buckets: new Map() },
  '60s': { size: 60000, buckets: new Map() }
};

function bucketKey(ts, size) {
  return Math.floor(ts / size) * size;
}

// simple idempotency store (in-memory, demo only; production should use Redis)
const recentEventIds = new Set();

// server app
const app = express();
app.use(helmet());
app.use(cors({ origin: true }));
app.use(bodyParser.json({ limit: '64kb' }));

// Health endpoints
app.get('/health', (req,res)=> res.json({status:'ok', time: new Date().toISOString()}));

// JWT helper
function verifyJWT(token) {
  try {
    return jwt.verify(token, config.JWT_SECRET);
  } catch(e) { return null; }
}

// REST fallback ingestion
app.post('/ingest', (req,res)=>{
  const auth = req.headers.authorization;
  if(!auth) return res.status(401).json({error:'no token'});
  const token = auth.replace('Bearer ','');
  if(!verifyJWT(token)) return res.status(401).json({error:'invalid token'});
  const payload = req.body;
  if(!payload || !payload.eventId || !payload.timestamp) return res.status(400).json({error:'malformed payload'});
  if (JSON.stringify(payload).length > config.MAX_PAYLOAD_BYTES) return res.status(413).json({error:'payload too large'});
  handleEvent(payload);
  return res.json({ok:true});
});

// simple login to get a demo token
app.post('/login', (req,res)=>{
  const user = req.body.user || 'demo';
  const token = jwt.sign({ user }, config.JWT_SECRET, { expiresIn: '2h' });
  res.json({ token });
});

const server = http.createServer(app);
const io = new socketio.Server(server, {
  maxHttpBufferSize: config.MAX_PAYLOAD_BYTES,
  cors: { origin: true }
});

// per-socket rate limiter
const socketRates = new Map();

io.use((socket, next) => {
  const token = socket.handshake.auth && socket.handshake.auth.token;
  if(!token) return next(new Error('auth required'));
  const payload = verifyJWT(token);
  if(!payload) return next(new Error('invalid token'));
  socket.user = payload.user || 'anon';
  return next();
});

io.on('connection', (socket) => {
  console.log('socket connected', socket.id, socket.user);

  socket.join('dashboards'); // simple room

  socket.on('ingest', (payload) => {
    // rate limiting
    const now = Date.now();
    const info = socketRates.get(socket.id) || { t: now, c: 0 };
    if(now - info.t >= 1000) { info.t = now; info.c = 0; }
    info.c++;
    socketRates.set(socket.id, info);
    if(info.c > config.RATE_LIMIT_PER_SEC) {
      socket.emit('throttle', { msg: 'rate limit' });
      return;
    }
    // protect size
    if (JSON.stringify(payload).length > config.MAX_PAYLOAD_BYTES) {
      socket.emit('error', { msg: 'payload too large' });
      return;
    }
    // handle
    handleEvent(payload, socket);
  });

  socket.on('request-replay', async (opts) => {
    // replay latest aggregates from DB
    const aggs = await Aggregate.find().sort({ts:1}).limit(100).lean();
    socket.emit('replay', aggs);
  });

  socket.on('disconnect', (reason) => {
    console.log('disconnect', socket.id, reason);
    socketRates.delete(socket.id);
  });
});

// Event handling
async function handleEvent(ev, socket=null) {
  try {
    // basic validation
    if(!ev.eventId || !ev.timestamp) return;
    // idempotency
    if(recentEventIds.has(ev.eventId)) return;
    recentEventIds.add(ev.eventId);
    setTimeout(()=> recentEventIds.delete(ev.eventId), 60*60*1000); // keep 1 hour
    // normalize
    const ts = typeof ev.timestamp === 'string' ? Date.parse(ev.timestamp) : ev.timestamp;
    const doc = {
      eventId: ev.eventId,
      timestamp: new Date(ts),
      userId: ev.userId || null,
      sessionId: ev.sessionId || null,
      route: ev.route || 'unknown',
      action: ev.action || 'unknown',
      metadata: ev.metadata || {}
    };
    // persist raw (async)
    Event.create(doc).catch(err=> console.error('persist err', err));
    // update windows
    for (let [name, win] of Object.entries(windows)) {
      const key = bucketKey(ts, win.size);
      const map = win.buckets;
      const entry = map.get(key) || { count:0, uniques: new Set(), routes: {} };
      entry.count += 1;
      if(doc.sessionId) entry.uniques.add(doc.sessionId);
      entry.routes[doc.route] = (entry.routes[doc.route]||0) + 1;
      map.set(key, entry);
    }
    // emit minimal delta to dashboards
    const delta = { eventId: ev.eventId, ts: new Date(ts).toISOString(), route: doc.route, action: doc.action };
    io.to('dashboards').volatile.emit('delta', delta);
  } catch (e) {
    console.error('handleEvent err', e);
  }
}

// background job: compact windows every 1s and persist aggregates
setInterval(async ()=> {
  const now = Date.now();
  for (let [name, win] of Object.entries(windows)) {
    const cutoff = now - win.size;
    // gather buckets at or before cutoff window time aligned to size
    const toPersist = [];
    for (let [k, v] of win.buckets) {
      if (k <= cutoff) {
        toPersist.push({ key: k, val: v });
        win.buckets.delete(k);
      }
    }
    if (toPersist.length) {
      // compute aggregate
      const counts = { total: 0, uniques: 0, topRoutes: {} };
      for (let p of toPersist) {
        counts.total += p.val.count;
        counts.uniques += p.val.uniques.size;
        for (let r of Object.keys(p.val.routes)) {
          counts.topRoutes[r] = (counts.topRoutes[r]||0) + p.val.routes[r];
        }
      }
      const aggDoc = new Aggregate({ window: name, ts: new Date(now), counts });
      aggDoc.save().catch(err=> console.error('agg save err', err));
      // broadcast compacted aggregate (deltas)
      io.to('dashboards').volatile.emit('aggregate', { window: name, ts: aggDoc.ts, counts });
    }
  }
}, 1000);

// simple compact-history job to keep DB small (runs every minute)
setInterval(async ()=> {
  try {
    const cutoff = new Date(Date.now() - 1000*60*60*24); // keep 1 day for aggregates
    await Aggregate.deleteMany({ ts: { $lt: cutoff } });
  } catch(e){ console.error('compact err', e); }
}, 60*1000);

// seed script

if (require.main === module) {
  // started as script
}

server.listen(config.PORT, ()=> console.log('Server listening on', config.PORT));