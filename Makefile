
.PHONY: up server client loadgen zip

up:
\tdocker-compose up --build

server:
\tcd server && npm install

client:
\tcd client && npm install

loadgen:
\tnode loadgen.js

zip:
\tzip -r realtime-dashboard.zip .
