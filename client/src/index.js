
// src/index.js - very small React + Chart.js dashboard
import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';

import { Chart, LineController, LineElement, PointElement, LinearScale, TimeScale, CategoryScale, BarController, BarElement, Tooltip, Legend } from 'chart.js';
import 'chartjs-adapter-date-fns';

import io from 'socket.io-client';

Chart.register(LineController, LineElement, PointElement, LinearScale, TimeScale, CategoryScale, BarController, BarElement, Tooltip, Legend);

function App() {
  const canvasRef = useRef();
  const [connected, setConnected] = useState(false);
  const chartRef = useRef();
  const [token, setToken] = useState('');

  useEffect(()=> {
    const t = localStorage.getItem('demo_jwt') || '';
    setToken(t);
    if(!t) return;
    const socket = io('http://localhost:4000', { auth: { token: t }, transports: ['websocket'], reconnectionAttempts: 5, reconnectionDelayMax: 5000 });
    socket.on('connect', ()=> setConnected(true));
    socket.on('disconnect', ()=> setConnected(false));
    socket.on('delta', (d)=> {
      // update chart with incoming delta (simple)
      addPoint(d);
    });
    socket.on('aggregate', (agg)=> {
      // show aggregate (not implemented: simple console)
      console.log('agg', agg);
    });
    socket.on('replay', (aggs)=> console.log('replay', aggs));
    socket.on('connect_error', (err)=> console.error('conn err', err));
    // request replay on connect
    socket.on('connect', ()=> socket.emit('request-replay', {}));
    return ()=> socket.close();
  }, [token]);

  useEffect(()=> {
    const ctx = canvasRef.current.getContext('2d');
    const cfg = {
      type: 'line',
      data: { labels: [], datasets: [{ label: 'Events/sec (delta)', data: [], fill:false, tension:0.2 }]},
      options: { responsive:true, plugins:{ tooltip:{ enabled:true } }, scales:{ x:{ type:'time', time:{ tooltipFormat:'HH:mm:ss', unit:'second' } }, y:{ beginAtZero:true } } }
    };
    chartRef.current = new Chart(ctx, cfg);
    return ()=> chartRef.current.destroy();
  }, []);

  function addPoint(d) {
    const ch = chartRef.current;
    if(!ch) return;
    ch.data.labels.push(new Date(d.ts));
    ch.data.datasets[0].data.push(1);
    // keep last 60 points
    if(ch.data.labels.length>60) {
      ch.data.labels.shift();
      ch.data.datasets[0].data.shift();
    }
    ch.update('none'); // debounce minimal
  }

  async function loginDemo() {
    // get token from server
    const res = await fetch('http://localhost:4000/login', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ user: 'demo' }) });
    const j = await res.json();
    localStorage.setItem('demo_jwt', j.token);
    setToken(j.token);
  }

  return (
    <div style={{ padding:20, fontFamily:'sans-serif' }}>
      <h2>Realtime Analytics Dashboard (demo)</h2>
      <div>Status: {connected ? 'Connected' : 'Disconnected'} {' '} <button onClick={loginDemo}>Get Demo Token</button></div>
      <canvas ref={canvasRef} style={{ width:'100%', maxWidth:800, height:300 }} />
      <div style={{ marginTop:10 }}><small>Note: This is a minimal demo client. Use loadgen to simulate events.</small></div>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<App />);
