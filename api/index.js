const express = require('express');
const cors = require('cors');
const swaggerUi = require('swagger-ui-express');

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
        summary: 'Obtener todas las familias',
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

// Redirect root to Swagger
app.get('/', (req, res) => {
  res.redirect('/api-docs/');
});

// Swagger
app.get('/api-docs.json', (req, res) => {
  res.json(swaggerSpec);
});
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
  explorer: true,
  customSiteTitle: 'API Invitaciones XV'
}));

// API CRUD
app.get('/guests', (req, res) => {
  res.json({ data: guests, total: guests.length, limit: guests.length, skip: 0 });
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
