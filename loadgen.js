
// loadgen.js - synthetic load generator (node)
const axios = require('axios');
const io = require('socket.io-client');
const jwt = require('jsonwebtoken');

const SERVER = process.env.SERVER || 'http://localhost:4000';
const SECRET = process.env.JWT_SECRET || 'demo-secret';

async function run() {
  const token = jwt.sign({ user: 'loadgen' }, SECRET, { expiresIn: '2h' });
  const socket = io(SERVER, { auth: { token }, transports: ['websocket'] });

  socket.on('connect', ()=> console.log('connected to server'));
  socket.on('throttle', (m)=> console.log('throttle', m));

  // emit events at bursts
  setInterval(()=> {
    const burst = Math.floor(Math.random()*30) + 10;
    for (let i=0;i<burst;i++) {
      const ev = {
        eventId: Math.random().toString(36).slice(2) + Date.now().toString(36),
        timestamp: Date.now(),
        userId: 'user_'+(Math.floor(Math.random()*1000)),
        sessionId: 'sess_'+(Math.floor(Math.random()*200)),
        route: ['/','/login','/product','/cart'][Math.floor(Math.random()*4)],
        action: ['click','view','error'][Math.floor(Math.random()*3)],
        metadata: { q: Math.random() }
      };
      socket.emit('ingest', ev);
    }
  }, 1000);
}

run().catch(e=> console.error(e));
