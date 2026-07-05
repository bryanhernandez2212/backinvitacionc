const express = require('express');
const cors = require('cors');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

let guests = [
  { id: '1', name: 'Familia García', count: 3, table: 1, arrived: false, status: 'confirmed', attendingCount: 3, createdAt: new Date().toISOString() },
  { id: '2', name: 'Familia López', count: 4, table: 2, arrived: true, status: 'confirmed', attendingCount: 4, createdAt: new Date().toISOString() },
  { id: '3', name: 'Familia Martínez', count: 2, table: null, arrived: false, status: 'pending', createdAt: new Date().toISOString() }
];
let nextId = 4;

const swaggerSpec = {
  openapi: '3.0.0',
  info: {
    title: 'API de Gestión de Invitados - XV Años',
    version: '1.0.0',
    description: 'API REST para gestionar invitados, confirmaciones y check-in de una fiesta de XV años'
  },
  servers: [
    { url: 'https://backinvitacionc.vercel.app', description: 'Producción' }
  ],
  tags: [
    { name: 'guests', description: 'Gestión de familias e invitados' }
  ],
  paths: {
    '/guests': {
      get: {
        tags: ['guests'],
        summary: 'Obtener familias pendientes de confirmar',
        description: 'Devuelve solo las familias cuyo status no es "confirmed" (las ya confirmadas se excluyen del listado)',
        responses: {
          200: { 
            description: 'OK',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: {
                      type: 'array',
                      items: { type: 'object' }
                    }
                  }
                }
              }
            }
          } 
        }
      },
      post: {
        tags: ['guests'],
        summary: 'Crear una nueva familia',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'count'],
                properties: {
                  name: { type: 'string' },
                  count: { type: 'number' },
                  table: { type: 'number' }
                }
              }
            }
          }
        },
        responses: { 201: { description: 'Creado' } }
      }
    },
    '/guests/{id}': {
      get: {
        tags: ['guests'],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } }
        ],
        responses: { 200: { description: 'OK' } }
      },
      patch: {
        tags: ['guests'],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } }
        ],
        requestBody: { 
          required: true,
          content: {
            'application/json': {
              schema: { type: 'object' }
            }
          }
        },
        responses: { 200: { description: 'OK' } }
      },
      delete: {
        tags: ['guests'],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } }
        ],
        responses: { 200: { description: 'OK' } }
      }
    }
  }
};

// Swagger UI CDN version
app.get('/', (req, res) => {
  res.send(`
<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <title>API Invitaciones XV</title>
  <link rel="stylesheet" href="https://unpkg.com/swagger-ui-dist@5/swagger-ui.css" />
  <style>
    html { box-sizing: border-box; overflow: -moz-scrollbars-vertical; overflow-y: scroll; }
    *, *:before, *:after { box-sizing: inherit; }
    body { margin: 0; background: #fafafa; }
  </style>
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script src="https://unpkg.com/swagger-ui-dist@5/swagger-ui-standalone-preset.js"></script>
  <script>
    window.onload = function() {
      SwaggerUIBundle({
        spec: ${JSON.stringify(swaggerSpec)},
        dom_id: '#swagger-ui',
        presets: [
          SwaggerUIBundle.presets.apis,
          SwaggerUIStandalonePreset
        ],
        layout: "StandaloneLayout",
        explorer: true
      });
    };
  </script>
</body>
</html>`);
});

// API CRUD
app.get('/guests', (req, res) => {
  const pending = guests.filter(g => g.status !== 'confirmed');
  res.json({ data: pending, total: pending.length, limit: pending.length, skip: 0 });
});

app.get('/guests/:id', (req, res) => {
  const guest = guests.find(g => g.id === req.params.id);
  if (!guest) return res.status(404).json({ error: 'Not found' });
  res.json(guest);
});

app.post('/guests', (req, res) => {
  const guest = {
    id: String(nextId++),
    name: req.body.name,
    count: parseInt(req.body.count),
    table: req.body.table ? parseInt(req.body.table) : null,
    arrived: false,
    status: req.body.status || 'pending',
    attendingCount: req.body.attendingCount || null,
    createdAt: new Date().toISOString()
  };
  guests.push(guest);
  res.status(201).json(guest);
});

app.patch('/guests/:id', (req, res) => {
  const index = guests.findIndex(g => g.id === req.params.id);
  if (index === -1) return res.status(404).json({ error: 'Not found' });
  guests[index] = { ...guests[index], ...req.body };
  if (req.body.count !== undefined) guests[index].count = parseInt(req.body.count);
  if (req.body.table !== undefined) guests[index].table = req.body.table ? parseInt(req.body.table) : null;
  guests[index].updatedAt = new Date().toISOString();
  res.json(guests[index]);
});

app.delete('/guests/:id', (req, res) => {
  const index = guests.findIndex(g => g.id === req.params.id);
  if (index === -1) return res.status(404).json({ error: 'Not found' });
  const deleted = guests.splice(index, 1)[0];
  res.json(deleted);
});

module.exports = app;
