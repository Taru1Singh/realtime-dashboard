
// seed.js - creates a demo user token and a few seed events
const jwt = require('jsonwebtoken');
const fs = require('fs');
const secret = process.env.JWT_SECRET || 'demo-secret';
const token = jwt.sign({ user: 'demo' }, secret, { expiresIn: '2h' });
console.log('Demo token:', token);
