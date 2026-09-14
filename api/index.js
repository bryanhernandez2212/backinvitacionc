const express = require('express');
const cors = require('cors');
const path = require('path');
const { initializeApp, cert } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

const app = express();
app.set('trust proxy', true);
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
initializeApp({ credential: cert(serviceAccount) });
const db = getFirestore();
const guestsCollection = db.collection('guests');

async function getAllGuests() {
  const snap = await guestsCollection.get();
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

async function getGuestById(id) {
  const doc = await guestsCollection.doc(id).get();
  return doc.exists ? { id: doc.id, ...doc.data() } : null;
}

const withErrorHandling = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_WHATSAPP_FROM = process.env.TWILIO_WHATSAPP_FROM; // ej. 'whatsapp:+14155238886'
const INVITATION_LINK = process.env.INVITATION_LINK;

function toWhatsAppNumber(telefono) {
  const conCodigoPais = telefono.startsWith('+') ? telefono : `+52${telefono.replace(/\D/g, '')}`;
  return `whatsapp:${conCodigoPais}`;
}

function buildWhatsAppLink(guest) {
  if (!guest.telefono) return null;
  const digitos = guest.telefono.startsWith('+')
    ? guest.telefono.slice(1).replace(/\D/g, '')
    : `52${guest.telefono.replace(/\D/g, '')}`;
  const mensaje = `¡Hola ${guest.name}! Están invitados a los XV años.` +
    (INVITATION_LINK ? ` Aquí está tu invitación: ${INVITATION_LINK}` : '');
  return `https://wa.me/${digitos}?text=${encodeURIComponent(mensaje)}`;
}

function withWhatsAppLink(guest) {
  return { ...guest, whatsappLink: buildWhatsAppLink(guest) };
}

const PENDIENTES_CSV_COLUMNS = ['id', 'tipo', 'name', 'count', 'table', 'attendingCount', 'status', 'arrived', 'telefono', 'whatsappLink', 'createdAt', 'updatedAt'];
const FAMILIAS_CSV_COLUMNS = ['name', 'status', 'telefono'];

function toCsvValue(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function guestsToCsv(guests, columns = PENDIENTES_CSV_COLUMNS) {
  const lines = [columns.join(',')];
  for (const g of guests) {
    lines.push(columns.map(col => toCsvValue(g[col])).join(','));
  }
  return '﻿' + lines.join('\n');
}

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
    { name: 'guests', description: 'Gestión de familias e invitados' },
    { name: 'mesas', description: 'Consulta de mesas y familias asignadas' },
    { name: 'mensajes', description: 'Envío masivo de invitaciones por WhatsApp' },
    { name: 'amigos', description: 'Confirmación de asistencia de amigos (invitados individuales sin mesa)' },
    { name: 'resumen', description: 'Conteos y totales para el panel de recepción' },
    { name: 'segundo-dia', description: 'Familias confirmadas que también asisten al segundo día' }
  ],
  paths: {
    '/guests': {
      get: {
        tags: ['guests'],
        summary: 'Obtener familias pendientes de confirmar (o confirmadas/todas con ?status=)',
        description: 'Sin parámetros, devuelve solo los invitados (familias y amigos) cuyo status no es "confirmed". Usa ?status=confirmed para ver únicamente los ya confirmados, o ?status=all para verlos todos. Usa ?tipo=familia para quedarte solo con familias (útil para poblar un select de "elegir familia a confirmar" sin que aparezcan las que ya confirmaron, ni los amigos). Cada familia trae count (pases invitados) y attendingCount (pases realmente confirmados) para poder comparar.',
        parameters: [
          { name: 'status', in: 'query', required: false, schema: { type: 'string', enum: ['pending', 'confirmed', 'all'] } },
          { name: 'tipo', in: 'query', required: false, schema: { type: 'string', enum: ['familia', 'amigo'] } }
        ],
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
                  table: { type: 'number', minimum: 1, description: 'Número de mesa asignada (cualquier entero positivo, sin límite superior fijo)' },
                  telefono: { type: 'string', description: 'Teléfono de contacto para el envío del link de invitación por mensaje masivo' }
                }
              }
            }
          }
        },
        responses: {
          201: { description: 'Creado' },
          400: { description: 'table inválida (debe ser un entero mayor o igual a 1)' }
        }
      }
    },
    '/guests/enviar-invitaciones': {
      post: {
        tags: ['mensajes'],
        summary: 'Enviar por WhatsApp el link de invitación a todas las familias con teléfono registrado',
        description: 'Envía el mismo link de invitación (variable de entorno INVITATION_LINK) vía WhatsApp (Twilio) a cada familia que tenga telefono. Requiere las variables de entorno TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM e INVITATION_LINK configuradas.',
        responses: {
          200: {
            description: 'Resumen del envío',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    total: { type: 'number' },
                    enviados: { type: 'number' },
                    fallidos: { type: 'number' },
                    resultados: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          id: { type: 'string' },
                          name: { type: 'string' },
                          telefono: { type: 'string' },
                          status: { type: 'string', enum: ['enviado', 'error'] },
                          error: { type: 'string' }
                        }
                      }
                    }
                  }
                }
              }
            }
          },
          500: { description: 'Faltan variables de entorno de Twilio/INVITATION_LINK' }
        }
      }
    },
    '/mesas': {
      get: {
        tags: ['mesas'],
        summary: 'Listar las mesas en uso con las familias asignadas',
        description: 'Devuelve únicamente los números de mesa que ya tienen al menos un invitado asignado (vía el campo table), ordenados ascendentemente; no hay un total fijo de mesas. Cada una incluye las familias asignadas, con pases (invitados) y confirmados (attendingCount) para comparar cuántos de los invitados realmente confirmaron',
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
                      items: {
                        type: 'object',
                        properties: {
                          mesa: { type: 'number' },
                          familias: {
                            type: 'array',
                            items: {
                              type: 'object',
                              properties: {
                                id: { type: 'string' },
                                name: { type: 'string' },
                                pases: { type: 'number' },
                                confirmados: { type: 'number', nullable: true },
                                status: { type: 'string', enum: ['pending', 'confirmed'] },
                                arrived: { type: 'boolean' }
                              }
                            }
                          }
                        }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    },
    '/resumen': {
      get: {
        tags: ['resumen'],
        summary: 'Conteo de familias y personas confirmadas, pendientes y faltantes',
        description: 'Un solo endpoint con los totales para el panel de recepción: familias confirmadas/pendientes, pases invitados vs confirmados (y cuántos faltan), y lo mismo para amigos. Si una familia está confirmada pero no tiene attendingCount capturado, se asume que confirmó todo su count.',
        responses: {
          200: {
            description: 'OK',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    familias: {
                      type: 'object',
                      properties: {
                        total: { type: 'number' },
                        confirmadas: { type: 'number' },
                        pendientes: { type: 'number' },
                        pasesInvitados: { type: 'number' },
                        pasesConfirmados: { type: 'number' },
                        pasesFaltantes: { type: 'number' }
                      }
                    },
                    amigos: {
                      type: 'object',
                      properties: {
                        total: { type: 'number' },
                        confirmados: { type: 'number' },
                        pendientes: { type: 'number' }
                      }
                    },
                    totalPersonasConfirmadas: { type: 'number' }
                  }
                }
              }
            }
          }
        }
      }
    },
    '/pendientes': {
      get: {
        tags: ['resumen'],
        summary: 'Listar todos los invitados sin confirmar (familias y amigos) con todos sus datos',
        description: 'Devuelve, con todos sus campos (incluyendo whatsappLink), a todos los invitados con status distinto de "confirmed" sin importar el tipo. Incluye tanto familias como amigos en un solo listado (data/total), y además los mismos registros separados por tipo (familias.data/familias.total y amigos.data/amigos.total) para que el front pueda mostrarlos por separado sin tener que filtrar client-side.',
        responses: {
          200: {
            description: 'OK',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: { type: 'array', items: { type: 'object' } },
                    total: { type: 'number' },
                    familias: {
                      type: 'object',
                      properties: {
                        data: { type: 'array', items: { type: 'object' } },
                        total: { type: 'number' }
                      }
                    },
                    amigos: {
                      type: 'object',
                      properties: {
                        data: { type: 'array', items: { type: 'object' } },
                        total: { type: 'number' }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    },
    '/pendientes/export': {
      get: {
        tags: ['resumen'],
        summary: 'Descargar en CSV el listado de familias sin confirmar',
        description: 'Mismo criterio que GET /pendientes pero solo familias (tipo="familia"), status distinto de "confirmed". Devuelve un archivo pendientes.csv descargable (Content-Type text/csv, Content-Disposition attachment) en vez de JSON. Incluye BOM UTF-8 para que Excel abra bien acentos y "ñ". Columnas: id, tipo, name, count, table, attendingCount, status, arrived, telefono, whatsappLink, createdAt, updatedAt.',
        responses: {
          200: {
            description: 'Archivo CSV',
            content: {
              'text/csv': {
                schema: { type: 'string', format: 'binary' }
              }
            }
          }
        }
      }
    },
    '/familias/export': {
      get: {
        tags: ['resumen'],
        summary: 'Descargar en CSV el listado global de todas las familias',
        description: 'Todas las familias (tipo="familia"), sin filtrar por status: incluye confirmadas y pendientes. Devuelve un archivo familias.csv descargable (Content-Type text/csv, Content-Disposition attachment) en vez de JSON. Incluye BOM UTF-8 para que Excel abra bien acentos y "ñ". Columnas: name, status, telefono.',
        responses: {
          200: {
            description: 'Archivo CSV',
            content: {
              'text/csv': {
                schema: { type: 'string', format: 'binary' }
              }
            }
          }
        }
      }
    },
    '/amigos': {
      post: {
        tags: ['amigos'],
        summary: 'Registrar el contacto de un amigo (uso de recepción) para poder enviarle la invitación',
        description: 'Alta de una persona que no pertenece a ninguna familia invitada, con su teléfono, para poder mandarle el link de invitación por WhatsApp. Queda con count=1, table=null y status="pending" (todavía no ha confirmado asistencia). No confunder con POST /amigos/confirmar, que es el que usa el invitado para decir que sí va a venir.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'telefono'],
                properties: {
                  name: { type: 'string' },
                  telefono: { type: 'string', description: 'Teléfono de contacto para poder enviarle el link de invitación' }
                }
              }
            }
          }
        },
        responses: {
          201: { description: 'Registrado' },
          400: { description: 'name o telefono faltante' }
        }
      },
      get: {
        tags: ['amigos'],
        summary: 'Listar amigos (contactos registrados y/o confirmados)',
        description: 'Usa ?status=confirmed para ver únicamente quiénes van a llegar, o ?status=pending para ver a quiénes solo se les ha registrado el contacto pero no han confirmado.',
        parameters: [
          { name: 'status', in: 'query', required: false, schema: { type: 'string', enum: ['pending', 'confirmed'] } }
        ],
        responses: {
          200: {
            description: 'OK',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: { type: 'array', items: { type: 'object' } },
                    total: { type: 'number' }
                  }
                }
              }
            }
          }
        }
      }
    },
    '/guests/{id}/segundo-dia': {
      post: {
        tags: ['segundo-dia'],
        summary: 'Agregar una familia confirmada al segundo día',
        description: 'Marca (segundoDia=true) a una familia ya existente y con status="confirmed" como asistente también del segundo día. Falla con 400 si el guest no es tipo="familia" o si no está confirmada.',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } }
        ],
        responses: {
          200: { description: 'OK' },
          400: { description: 'El guest no es una familia confirmada' },
          404: { description: 'No encontrado' }
        }
      },
      delete: {
        tags: ['segundo-dia'],
        summary: 'Quitar una familia del segundo día',
        description: 'Marca segundoDia=false. No elimina el registro de la familia, solo su participación en el segundo día.',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } }
        ],
        responses: {
          200: { description: 'OK' },
          404: { description: 'No encontrado' }
        }
      }
    },
    '/segundo-dia': {
      get: {
        tags: ['segundo-dia'],
        summary: 'Listar familias del segundo día y sus totales',
        description: 'Devuelve las familias (tipo="familia") con segundoDia=true, junto con el total de familias y el total de invitados (attendingCount, o count si no hay attendingCount capturado).',
        responses: {
          200: {
            description: 'OK',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    data: { type: 'array', items: { type: 'object' } },
                    total: { type: 'number' },
                    totalInvitados: { type: 'number' }
                  }
                }
              }
            }
          }
        }
      }
    },
    '/amigos/confirmar': {
      post: {
        tags: ['amigos'],
        summary: 'El invitado confirma que sí asistirá (botón "Soy amigo/a" de la invitación)',
        description: 'Endpoint público para que un amigo confirme su propia asistencia con solo su nombre. Crea un registro independiente y ya confirmado (count=1, table=null, status="confirmed", attendingCount=1) sin buscar ni enlazarlo con contactos registrados previamente vía POST /amigos. Si la persona responde que no va a asistir, no hay que llamar a nada.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string' }
                }
              }
            }
          }
        },
        responses: {
          201: { description: 'Confirmado' },
          400: { description: 'name es requerido' }
        }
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
  const currentServer = `${req.protocol}://${req.get('host')}`;
  const specParaEsteServidor = {
    ...swaggerSpec,
    servers: [
      { url: currentServer, description: 'Este servidor' },
      ...swaggerSpec.servers
    ]
  };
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
        spec: ${JSON.stringify(specParaEsteServidor)},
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
app.get('/guests', withErrorHandling(async (req, res) => {
  const all = await getAllGuests();
  let resultado;
  if (req.query.status === 'confirmed') {
    resultado = all.filter(g => g.status === 'confirmed');
  } else if (req.query.status === 'all') {
    resultado = all;
  } else {
    resultado = all.filter(g => g.status !== 'confirmed');
  }
  if (req.query.tipo === 'familia' || req.query.tipo === 'amigo') {
    resultado = resultado.filter(g => g.tipo === req.query.tipo);
  }
  const data = resultado.map(withWhatsAppLink);
  res.json({ data, total: data.length, limit: data.length, skip: 0 });
}));

app.get('/guests/:id', withErrorHandling(async (req, res) => {
  const guest = await getGuestById(req.params.id);
  if (!guest) return res.status(404).json({ error: 'Not found' });
  res.json(withWhatsAppLink(guest));
}));

app.post('/guests', withErrorHandling(async (req, res) => {
  const tableProvided = req.body.table !== undefined && req.body.table !== null && req.body.table !== '';
  const table = tableProvided ? parseInt(req.body.table) : null;
  if (tableProvided && (!Number.isInteger(table) || table < 1)) {
    return res.status(400).json({ error: 'table debe ser un número entero mayor o igual a 1' });
  }
  const guest = {
    name: req.body.name,
    count: parseInt(req.body.count),
    table,
    arrived: false,
    status: req.body.status || 'pending',
    attendingCount: req.body.attendingCount || null,
    telefono: req.body.telefono || null,
    tipo: 'familia',
    segundoDia: false,
    createdAt: new Date().toISOString()
  };
  const docRef = await guestsCollection.add(guest);
  res.status(201).json(withWhatsAppLink({ id: docRef.id, ...guest }));
}));

app.post('/amigos', withErrorHandling(async (req, res) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const telefono = typeof req.body.telefono === 'string' ? req.body.telefono.trim() : '';
  if (!name) {
    return res.status(400).json({ error: 'name es requerido' });
  }
  if (!telefono) {
    return res.status(400).json({ error: 'telefono es requerido' });
  }
  const amigo = {
    name,
    count: 1,
    table: null,
    arrived: false,
    status: 'pending',
    attendingCount: null,
    telefono,
    tipo: 'amigo',
    createdAt: new Date().toISOString()
  };
  const docRef = await guestsCollection.add(amigo);
  res.status(201).json(withWhatsAppLink({ id: docRef.id, ...amigo }));
}));

app.post('/amigos/confirmar', withErrorHandling(async (req, res) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    return res.status(400).json({ error: 'name es requerido' });
  }
  const amigo = {
    name,
    count: 1,
    table: null,
    arrived: false,
    status: 'confirmed',
    attendingCount: 1,
    telefono: null,
    tipo: 'amigo',
    createdAt: new Date().toISOString()
  };
  const docRef = await guestsCollection.add(amigo);
  res.status(201).json({ id: docRef.id, ...amigo });
}));

app.get('/amigos', withErrorHandling(async (req, res) => {
  const all = await getAllGuests();
  let amigos = all.filter(g => g.tipo === 'amigo');
  if (req.query.status) {
    amigos = amigos.filter(g => g.status === req.query.status);
  }
  res.json({ data: amigos.map(withWhatsAppLink), total: amigos.length });
}));

app.post('/guests/enviar-invitaciones', withErrorHandling(async (req, res) => {
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_WHATSAPP_FROM || !INVITATION_LINK) {
    return res.status(500).json({
      error: 'Faltan variables de entorno: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_WHATSAPP_FROM, INVITATION_LINK'
    });
  }

  const all = await getAllGuests();
  const destinatarios = all.filter(g => g.telefono);
  const auth = Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString('base64');

  const resultados = await Promise.all(destinatarios.map(async (g) => {
    const body = new URLSearchParams({
      From: TWILIO_WHATSAPP_FROM,
      To: toWhatsAppNumber(g.telefono),
      Body: `¡Hola ${g.name}! Están invitados a los XV años. Aquí está tu invitación: ${INVITATION_LINK}`
    });
    try {
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.message || 'Error de Twilio');
      return { id: g.id, name: g.name, telefono: g.telefono, status: 'enviado' };
    } catch (err) {
      return { id: g.id, name: g.name, telefono: g.telefono, status: 'error', error: err.message };
    }
  }));

  const enviados = resultados.filter(r => r.status === 'enviado').length;
  res.json({ total: resultados.length, enviados, fallidos: resultados.length - enviados, resultados });
}));

app.patch('/guests/:id', withErrorHandling(async (req, res) => {
  const docRef = guestsCollection.doc(req.params.id);
  const doc = await docRef.get();
  if (!doc.exists) return res.status(404).json({ error: 'Not found' });
  if (req.body.table !== undefined && req.body.table !== null && req.body.table !== '') {
    const table = parseInt(req.body.table);
    if (!Number.isInteger(table) || table < 1) {
      return res.status(400).json({ error: 'table debe ser un número entero mayor o igual a 1' });
    }
  }
  const updates = { ...req.body };
  if (req.body.count !== undefined) updates.count = parseInt(req.body.count);
  if (req.body.table !== undefined) updates.table = req.body.table ? parseInt(req.body.table) : null;
  updates.updatedAt = new Date().toISOString();
  await docRef.update(updates);
  const updatedDoc = await docRef.get();
  res.json(withWhatsAppLink({ id: updatedDoc.id, ...updatedDoc.data() }));
}));

app.post('/guests/:id/segundo-dia', withErrorHandling(async (req, res) => {
  const docRef = guestsCollection.doc(req.params.id);
  const doc = await docRef.get();
  if (!doc.exists) return res.status(404).json({ error: 'Not found' });
  const guest = doc.data();
  if (guest.tipo !== 'familia') {
    return res.status(400).json({ error: 'Solo las familias pueden agregarse al segundo día' });
  }
  if (guest.status !== 'confirmed') {
    return res.status(400).json({ error: 'Solo familias confirmadas pueden agregarse al segundo día' });
  }
  await docRef.update({ segundoDia: true, updatedAt: new Date().toISOString() });
  const updatedDoc = await docRef.get();
  res.json(withWhatsAppLink({ id: updatedDoc.id, ...updatedDoc.data() }));
}));

app.delete('/guests/:id/segundo-dia', withErrorHandling(async (req, res) => {
  const docRef = guestsCollection.doc(req.params.id);
  const doc = await docRef.get();
  if (!doc.exists) return res.status(404).json({ error: 'Not found' });
  await docRef.update({ segundoDia: false, updatedAt: new Date().toISOString() });
  const updatedDoc = await docRef.get();
  res.json(withWhatsAppLink({ id: updatedDoc.id, ...updatedDoc.data() }));
}));

app.get('/mesas', withErrorHandling(async (req, res) => {
  const all = await getAllGuests();
  const numerosDeMesa = [...new Set(all.filter(g => g.table != null).map(g => g.table))].sort((a, b) => a - b);
  const mesas = numerosDeMesa.map(mesa => {
    const familias = all
      .filter(g => g.table === mesa)
      .map(g => ({ id: g.id, name: g.name, pases: g.count, confirmados: g.attendingCount, status: g.status, arrived: g.arrived }));
    return { mesa, familias };
  });
  res.json({ data: mesas });
}));

app.get('/resumen', withErrorHandling(async (req, res) => {
  const all = await getAllGuests();
  const familias = all.filter(g => g.tipo === 'familia');
  const amigos = all.filter(g => g.tipo === 'amigo');

  const familiasConfirmadas = familias.filter(g => g.status === 'confirmed');
  const familiasPendientes = familias.filter(g => g.status !== 'confirmed');
  const amigosConfirmados = amigos.filter(g => g.status === 'confirmed');
  const amigosPendientes = amigos.filter(g => g.status !== 'confirmed');

  const pasesInvitados = familias.reduce((suma, g) => suma + (g.count || 0), 0);
  const pasesConfirmados = familiasConfirmadas.reduce(
    (suma, g) => suma + (g.attendingCount != null ? g.attendingCount : g.count),
    0
  );

  res.json({
    familias: {
      total: familias.length,
      confirmadas: familiasConfirmadas.length,
      pendientes: familiasPendientes.length,
      pasesInvitados,
      pasesConfirmados,
      pasesFaltantes: pasesInvitados - pasesConfirmados
    },
    amigos: {
      total: amigos.length,
      confirmados: amigosConfirmados.length,
      pendientes: amigosPendientes.length
    },
    totalPersonasConfirmadas: pasesConfirmados + amigosConfirmados.length
  });
}));

app.get('/segundo-dia', withErrorHandling(async (req, res) => {
  const all = await getAllGuests();
  const familias = all
    .filter(g => g.tipo === 'familia' && g.segundoDia === true)
    .map(withWhatsAppLink);
  const totalInvitados = familias.reduce(
    (suma, g) => suma + (g.attendingCount != null ? g.attendingCount : g.count),
    0
  );
  res.json({ data: familias, total: familias.length, totalInvitados });
}));

app.get('/pendientes', withErrorHandling(async (req, res) => {
  const all = await getAllGuests();
  const pendientes = all.filter(g => g.status !== 'confirmed').map(withWhatsAppLink);
  const familias = pendientes.filter(g => g.tipo === 'familia');
  const amigos = pendientes.filter(g => g.tipo === 'amigo');
  res.json({
    data: pendientes,
    total: pendientes.length,
    familias: { data: familias, total: familias.length },
    amigos: { data: amigos, total: amigos.length }
  });
}));

app.get('/pendientes/export', withErrorHandling(async (req, res) => {
  const all = await getAllGuests();
  const pendientes = all.filter(g => g.status !== 'confirmed' && g.tipo === 'familia').map(withWhatsAppLink);
  const csv = guestsToCsv(pendientes);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="pendientes.csv"');
  res.send(csv);
}));

app.get('/familias/export', withErrorHandling(async (req, res) => {
  const all = await getAllGuests();
  const familias = all.filter(g => g.tipo === 'familia').map(withWhatsAppLink);
  const csv = guestsToCsv(familias, FAMILIAS_CSV_COLUMNS);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="familias.csv"');
  res.send(csv);
}));

app.delete('/guests/:id', withErrorHandling(async (req, res) => {
  const docRef = guestsCollection.doc(req.params.id);
  const doc = await docRef.get();
  if (!doc.exists) return res.status(404).json({ error: 'Not found' });
  const deleted = { id: doc.id, ...doc.data() };
  await docRef.delete();
  res.json(deleted);
}));

if (require.main === module) {
  const PORT = process.env.PORT || 3000;
  app.listen(PORT, () => console.log(`Servidor corriendo en http://localhost:${PORT}`));
}

module.exports = app;
