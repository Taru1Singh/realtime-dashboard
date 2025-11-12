
// scripts/start-simple.js - minimal static file server for client
const express = require('express');
const path = require('path');
const app = express();
app.use('/src', express.static(path.join(__dirname, '..', 'src')));
app.use('/', express.static(path.join(__dirname, '..', 'public')));
const port = process.env.PORT || 3000;
app.listen(port, ()=> console.log('Client served at http://localhost:'+port));
