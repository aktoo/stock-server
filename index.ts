import express from 'express';
import dotenv from 'dotenv';
import { setupStaticServing } from './static-serve.js';
import { db, sql } from './database.js';
import QRCode from 'qrcode';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import http from 'http';
import { Server } from 'socket.io';
import xlsx from 'xlsx';

dotenv.config();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*', // Adjust for production
    methods: ['GET', 'POST'],
  },
});

io.on('connection', (socket) => {
  console.log('A user connected:', socket.id);
  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
  });
});

// Multer setup for image uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const uploadDir = path.join(process.env.DATA_DIRECTORY || './data', 'images');
    if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
    }
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});

const fileUpload = multer({ storage: multer.memoryStorage() });

const upload = multer({ 
  storage: storage,
  fileFilter: (req, file, cb) => {
    const allowedTypes = /jpeg|jpg|png|gif|webp/;
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);
    
    if (mimetype && extname) {
      cb(null, true);
    } else {
      cb(new Error('Only image files are allowed'));
    }
  },
  limits: { fileSize: 5 * 1024 * 1024 } // 5MB limit
});

// Body parsing middleware
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Serve images
app.use('/images', express.static(path.join(process.env.DATA_DIRECTORY || './data', 'images')));

// Teams API
app.get('/api/teams', async (req, res) => {
  try {
    console.log('Fetching all teams');
    const teams = await db.selectFrom('teams').selectAll().execute();
    console.log(`Found ${teams.length} teams`);
    res.json(teams);
  } catch (error) {
    console.error('Error fetching teams:', error);
    res.status(500).json({ error: 'Failed to fetch teams' });
  }
});

app.post('/api/teams', async (req, res) => {
  try {
    console.log('Creating new team:', req.body);
    const { name, league, country } = req.body;
    
    if (!name) {
      res.status(400).json({ error: 'Team name is required' });
      return;
    }

    const team = await db
      .insertInto('teams')
      .values({
        name,
        league: league || null,
        country: country || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    console.log('Created team:', team);
    res.status(201).json(team);
  } catch (error) {
    console.error('Error creating team:', error);
    res.status(500).json({ error: 'Failed to create team' });
  }
});

// Customers API
app.get('/api/customers', async (req, res) => {
  try {
    console.log('Fetching all customers');
    const customers = await db.selectFrom('customers').selectAll().execute();
    console.log(`Found ${customers.length} customers`);
    res.json(customers);
  } catch (error) {
    console.error('Error fetching customers:', error);
    res.status(500).json({ error: 'Failed to fetch customers' });
  }
});

app.post('/api/customers', async (req, res) => {
  try {
    console.log('Creating new customer:', req.body);
    const { name, email, phone, address } = req.body;
    
    if (!name) {
      res.status(400).json({ error: 'Customer name is required' });
      return;
    }

    const customer = await db
      .insertInto('customers')
      .values({
        name,
        email: email || null,
        phone: phone || null,
        address: address || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    console.log('Created customer:', customer);
    res.status(201).json(customer);
  } catch (error) {
    console.error('Error creating customer:', error);
    res.status(500).json({ error: 'Failed to create customer' });
  }
});

// Jerseys API
app.get('/api/jerseys', async (req, res) => {
  try {
    console.log('Fetching all jerseys');
    const jerseys = await db
      .selectFrom('jerseys')
      .leftJoin('teams', 'jerseys.team_id', 'teams.id')
      .select([
        'jerseys.id',
        'jerseys.team_id',
        'jerseys.name',
        'jerseys.season',
        'jerseys.type',
        'jerseys.supplier',
        'jerseys.cost_price',
        'jerseys.retail_price',
        'jerseys.image_path',
        'jerseys.description',
        'jerseys.created_at',
        'jerseys.updated_at',
        'teams.name as team_name',
        'teams.league as team_league'
      ])
      .execute();
    
    console.log(`Found ${jerseys.length} jerseys`);
    res.json(jerseys);
  } catch (error) {
    console.error('Error fetching jerseys:', error);
    res.status(500).json({ error: 'Failed to fetch jerseys' });
  }
});

app.post('/api/jerseys', upload.single('image'), async (req, res) => {
  try {
    console.log('Creating new jersey:', req.body);
    const { team_id, season, type, supplier, cost_price, retail_price, description } = req.body;
    
    if (!team_id || !season) {
      res.status(400).json({ error: 'Team and season are required' });
      return;
    }

    const team = await db.selectFrom('teams').select('name').where('id', '=', parseInt(team_id)).executeTakeFirst();

    if (!team) {
        res.status(404).json({ error: 'Team not found' });
        return;
    }

    const jerseyType = type || 'Home';
    const name = `${team.name} ${season} ${jerseyType}`;

    const jersey = await db
      .insertInto('jerseys')
      .values({
        team_id: parseInt(team_id),
        name,
        season,
        type: jerseyType,
        supplier: supplier || null,
        cost_price: parseFloat(cost_price) || 0.0,
        retail_price: parseFloat(retail_price) || 0.0,
        image_path: req.file ? req.file.filename : null,
        description: description || null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    console.log('Created jersey:', jersey);
    res.status(201).json(jersey);
  } catch (error) {
    console.error('Error creating jersey:', error);
    res.status(500).json({ error: 'Failed to create jersey' });
  }
});

app.get('/api/jerseys/:id', async (req, res) => {
  try {
    const jerseyId = parseInt(req.params.id);
    console.log(`Fetching jersey ${jerseyId}`);
    
    const jersey = await db
      .selectFrom('jerseys')
      .leftJoin('teams', 'jerseys.team_id', 'teams.id')
      .select([
        'jerseys.id',
        'jerseys.team_id',
        'jerseys.name',
        'jerseys.season',
        'jerseys.type',
        'jerseys.supplier',
        'jerseys.cost_price',
        'jerseys.retail_price',
        'jerseys.image_path',
        'jerseys.description',
        'jerseys.created_at',
        'jerseys.updated_at',
        'teams.name as team_name',
        'teams.league as team_league'
      ])
      .where('jerseys.id', '=', jerseyId)
      .executeTakeFirst();

    if (!jersey) {
      res.status(404).json({ error: 'Jersey not found' });
      return;
    }

    console.log('Found jersey:', jersey);
    res.json(jersey);
  } catch (error) {
    console.error('Error fetching jersey:', error);
    res.status(500).json({ error: 'Failed to fetch jersey' });
  }
});

app.delete('/api/jerseys/:id', async (req, res) => {
  try {
    const jerseyId = parseInt(req.params.id);
    console.log(`Deleting jersey ${jerseyId}`);

    const result = await db
      .deleteFrom('jerseys')
      .where('id', '=', jerseyId)
      .executeTakeFirst();

    if (result.numDeletedRows === 0n) {
      res.status(404).json({ error: 'Jersey not found' });
      return;
    }

    io.emit('jersey:deleted', { jerseyId });
    console.log(`Deleted jersey ${jerseyId}`);
    res.status(204).send();
  } catch (error) {
    console.error('Error deleting jersey:', error);
    res.status(500).json({ error: 'Failed to delete jersey' });
  }
});

// Variants API
app.get('/api/jerseys/:id/variants', async (req, res) => {
  try {
    const jerseyId = parseInt(req.params.id);
    console.log(`Fetching variants for jersey ${jerseyId}`);
    
    const variants = await db
      .selectFrom('variants')
      .selectAll()
      .where('jersey_id', '=', jerseyId)
      .execute();
    
    console.log(`Found ${variants.length} variants`);
    res.json(variants);
  } catch (error) {
    console.error('Error fetching variants:', error);
    res.status(500).json({ error: 'Failed to fetch variants' });
  }
});

app.post('/api/variants', async (req, res) => {
  try {
    console.log('Creating new variant:', req.body);
    const { jersey_id, size, sku, stock_quantity, low_stock_threshold, sleeve } = req.body;
    
    if (!jersey_id || !size || !sku) {
      res.status(400).json({ error: 'Jersey ID, size, and SKU are required' });
      return;
    }

    const variant = await db
      .insertInto('variants')
      .values({
        jersey_id: parseInt(jersey_id),
        size,
        sku,
        sleeve: sleeve || null,
        stock_quantity: parseInt(stock_quantity) || 0,
        low_stock_threshold: parseInt(low_stock_threshold) || 5,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    io.emit('variant:created', { jersey_id: variant.jersey_id, variant });
    console.log('Created variant:', variant);
    res.status(201).json(variant);
  } catch (error) {
    console.error('Error creating variant:', error);
    if ((error as any).code === 'SQLITE_CONSTRAINT_UNIQUE') {
      res.status(409).json({ error: 'SKU already exists' });
      return;
    }
    res.status(500).json({ error: 'Failed to create variant' });
  }
});

app.delete('/api/variants/:id', async (req, res) => {
  try {
    const variantId = parseInt(req.params.id);
    console.log(`Deleting variant ${variantId}`);

    const variant = await db.selectFrom('variants').select(['jersey_id', 'sku']).where('id', '=', variantId).executeTakeFirst();
    if (!variant) {
      res.status(404).json({ error: 'Variant not found' });
      return;
    }

    // Check if there are any sales associated with this variant's SKU
    const salesCountResult = await db
      .selectFrom('sales')
      .select(db.fn.count('id').as('count'))
      .where('sku', '=', variant.sku)
      .executeTakeFirst();

    const salesCount = Number(salesCountResult?.count || 0);

    if (salesCount > 0) {
      res.status(400).json({ error: `Cannot delete variant with SKU ${variant.sku} because it has ${salesCount} associated sales.` });
      return;
    }

    const result = await db
      .deleteFrom('variants')
      .where('id', '=', variantId)
      .executeTakeFirst();

    if (result.numDeletedRows === 0n) {
      res.status(404).json({ error: 'Variant not found' });
      return;
    }

    io.emit('variant:deleted', { jersey_id: variant.jersey_id, variantId });
    console.log(`Deleted variant ${variantId}`);
    res.status(204).send();
  } catch (error) {
    console.error('Error deleting variant:', error);
    res.status(500).json({ error: 'Failed to delete variant' });
  }
});

// Stock management
app.post('/api/stock/receive', async (req, res) => {
  try {
    console.log('Receiving stock:', req.body);
    const { sku, quantity } = req.body;
    
    if (!sku || !quantity) {
      res.status(400).json({ error: 'SKU and quantity are required' });
      return;
    }

    // Update variant stock
    const updateResult = await db
      .updateTable('variants')
      .set({
        stock_quantity: sql`stock_quantity + ${quantity}`,
        updated_at: new Date().toISOString(),
      })
      .where('sku', '=', sku)
      .returning(['stock_quantity', 'jersey_id', 'size'])
      .executeTakeFirst();

    if (!updateResult) {
      res.status(404).json({ error: 'Variant not found' });
      return;
    }

    // Record stock movement
    await db
      .insertInto('stock_movements')
      .values({
        sku,
        movement_type: 'receive',
        quantity: parseInt(quantity),
        timestamp: new Date().toISOString(),
        notes: 'Stock received',
      })
      .execute();

    io.emit('stock:updated', { 
      sku, 
      newQuantity: updateResult.stock_quantity,
      jersey_id: updateResult.jersey_id,
      size: updateResult.size,
    });
    console.log(`Received ${quantity} units of ${sku}`);
    res.json({ success: true, message: `Received ${quantity} units` });
  } catch (error) {
    console.error('Error receiving stock:', error);
    res.status(500).json({ error: 'Failed to receive stock' });
  }
});

// Sales API
app.post('/api/sales', async (req, res) => {
  try {
    console.log('Processing sale:', req.body);
    const { sku, quantity, discount_amount, customer_name, notes } = req.body;
    
    if (!sku || !quantity) {
      res.status(400).json({ error: 'SKU and quantity are required' });
      return;
    }

    // Get variant and jersey info
    const variant = await db
      .selectFrom('variants')
      .leftJoin('jerseys', 'variants.jersey_id', 'jerseys.id')
      .select([
        'variants.stock_quantity',
        'variants.jersey_id',
        'variants.size',
        'jerseys.retail_price',
      ])
      .where('variants.sku', '=', sku)
      .executeTakeFirst();

    if (!variant) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }

    if (variant.stock_quantity < quantity) {
      res.status(400).json({ error: 'Insufficient stock' });
      return;
    }

    const originalPrice = variant.retail_price || 0;
    const discountAmount = parseFloat(discount_amount) || 0;
    const salePrice = Math.max(0, originalPrice - discountAmount);

    // Create sale record
    const sale = await db
      .insertInto('sales')
      .values({
        sku,
        quantity: parseInt(quantity),
        sale_price: salePrice,
        discount_amount: discountAmount,
        original_price: originalPrice,
        timestamp: new Date().toISOString(),
        customer_name: customer_name || null,
        notes: notes || null,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    // Update stock
    const updatedVariant = await db
      .updateTable('variants')
      .set({
        stock_quantity: sql`stock_quantity - ${quantity}`,
        updated_at: new Date().toISOString(),
      })
      .where('sku', '=', sku)
      .returning('stock_quantity')
      .executeTakeFirstOrThrow();

    // Record stock movement
    await db
      .insertInto('stock_movements')
      .values({
        sku,
        movement_type: 'sale',
        quantity: -parseInt(quantity),
        timestamp: new Date().toISOString(),
        notes: `Sale #${sale.id}`,
        reference_id: sale.id,
      })
      .execute();

    io.emit('sale:created', sale);
    io.emit('stock:updated', { 
      sku, 
      newQuantity: updatedVariant.stock_quantity,
      jersey_id: variant.jersey_id,
      size: variant.size,
    });

    console.log('Sale processed:', sale);
    res.status(201).json(sale);
  } catch (error) {
    console.error('Error processing sale:', error);
    res.status(500).json({ error: 'Failed to process sale' });
  }
});

app.get('/api/sales', async (req, res) => {
  try {
    console.log('Fetching sales');
    const sales = await db.selectFrom('sales').selectAll().orderBy('timestamp', 'desc').execute();
    console.log(`Found ${sales.length} sales`);
    res.json(sales);
  } catch (error) {
    console.error('Error fetching sales:', error);
    res.status(500).json({ error: 'Failed to fetch sales' });
  }
});

app.delete('/api/sales/:id', async (req, res) => {
  const saleId = parseInt(req.params.id);
  console.log(`Attempting to delete sale ${saleId}`);

  try {
    const { error, stockUpdateInfo } = await db.transaction().execute(async (trx) => {
      // 1. Find the sale to be deleted
      const sale = await trx
        .selectFrom('sales')
        .selectAll()
        .where('id', '=', saleId)
        .executeTakeFirst();

      if (!sale) {
        return { error: 'Sale not found' };
      }

      // 2. Find the variant to update stock (it might not exist)
      const variant = await trx
        .selectFrom('variants')
        .select(['id', 'jersey_id', 'size'])
        .where('sku', '=', sale.sku)
        .executeTakeFirst();
      
      let stockUpdateResult = null;

      if (variant) {
        // 3. Revert stock quantity if variant exists
        const updatedVariant = await trx
          .updateTable('variants')
          .set({ stock_quantity: sql`stock_quantity + ${sale.quantity}` })
          .where('sku', '=', sale.sku)
          .returning('stock_quantity')
          .executeTakeFirst();

        if (updatedVariant) {
          // 4. Record stock movement for the reversal
          await trx
            .insertInto('stock_movements')
            .values({
              sku: sale.sku,
              movement_type: 'sale_reversal',
              quantity: sale.quantity,
              timestamp: new Date().toISOString(),
              notes: `Reversal for deleted sale #${sale.id}`,
              reference_id: sale.id,
            })
            .execute();
          
          stockUpdateResult = {
            sku: sale.sku,
            newQuantity: updatedVariant.stock_quantity,
            jersey_id: variant.jersey_id,
            size: variant.size,
          };
        } else {
           console.warn(`Failed to update stock for SKU ${sale.sku} during sale reversal. Variant might have been deleted during transaction.`);
        }
      } else {
        console.warn(`Variant with SKU ${sale.sku} not found for sale ${sale.id}. Cannot revert stock. Deleting sale record only.`);
      }

      // 5. Delete the sale record
      const deleteResult = await trx
        .deleteFrom('sales')
        .where('id', '=', saleId)
        .executeTakeFirst();

      if (deleteResult.numDeletedRows === 0n) {
        // Should have been caught by the initial find, but as a safeguard
        return { error: 'Sale not found during deletion' };
      }

      return { stockUpdateInfo: stockUpdateResult };
    });

    if (error) {
      res.status(404).json({ error });
      return;
    }

    // Emit events after successful transaction
    io.emit('sale:deleted', { saleId });
    if (stockUpdateInfo) {
      io.emit('stock:updated', stockUpdateInfo);
    }

    console.log(`Successfully deleted sale ${saleId}.`);
    res.status(204).send();

  } catch (err) {
    console.error(`Error deleting sale ${saleId}:`, err);
    res.status(500).json({ error: 'Failed to delete sale' });
  }
});

// Coupon API
app.post('/api/coupons/preview', fileUpload.single('file'), (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'No file uploaded.' });
    return;
  }

  try {
    const workbook = xlsx.read(req.file.buffer, { type: 'buffer' });
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const data = xlsx.utils.sheet_to_json(worksheet, { header: 1 });
    
    const coupons = data
      .map(row => (row as any[])[0])
      .filter(coupon => coupon != null && coupon.toString().trim() !== '')
      .slice(0, 10);

    res.json({ coupons });
  } catch (error) {
    console.error('Error parsing coupon file for preview:', error);
    res.status(500).json({ error: 'Failed to parse file. Make sure it is a valid .xlsx file.' });
  }
});

app.post('/api/coupons/import', fileUpload.single('file'), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'No file uploaded.' });
    return;
  }

  try {
    const workbook = xlsx.read(req.file.buffer, { type: 'buffer' });
    const sheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[sheetName];
    const data = xlsx.utils.sheet_to_json(worksheet, { header: 1 });

    const coupons = data
      .map(row => (row as any[])[0])
      .filter(coupon => coupon != null && coupon.toString().trim() !== '')
      .map(coupon => ({
        code: coupon.toString().trim(),
        is_used: 0,
        created_at: new Date().toISOString(),
      }));

    if (coupons.length === 0) {
      res.status(400).json({ error: 'No coupons found in the file.' });
      return;
    }

    const result = await db.insertInto('coupons').values(coupons).onConflict((oc) => oc.doNothing()).execute();
    
    const insertedCount = result.reduce((sum, r) => sum + Number(r.numInsertedOrUpdatedRows || 0), 0);

    res.status(201).json({ message: `${insertedCount} coupons imported successfully. ${coupons.length - insertedCount} duplicates were ignored.` });
  } catch (error) {
    console.error('Error importing coupons:', error);
    res.status(500).json({ error: 'Failed to import coupons.' });
  }
});

app.get('/api/coupons', async (req, res) => {
  try {
    const coupons = await db
      .selectFrom('coupons')
      .selectAll()
      .where('is_used', '=', 0)
      .orderBy('id', 'asc')
      .execute();
    res.json(coupons);
  } catch (error) {
    console.error('Error fetching coupons:', error);
    res.status(500).json({ error: 'Failed to fetch coupons.' });
  }
});

app.post('/api/coupons/:id/copy', async (req, res) => {
  const id = parseInt(req.params.id);
  try {
    const result = await db
      .updateTable('coupons')
      .set({
        is_used: 1,
        used_at: new Date().toISOString(),
      })
      .where('id', '=', id)
      .where('is_used', '=', 0)
      .returning('code')
      .executeTakeFirst();

    if (!result) {
      res.status(404).json({ error: 'Coupon not found or already used.' });
      return;
    }

    res.json({ message: 'Coupon copied & removed from list.', code: result.code });
  } catch (error) {
    console.error(`Error marking coupon ${id} as used:`, error);
    res.status(500).json({ error: 'Failed to copy coupon.' });
  }
});

app.get('/api/coupons/export', async (req, res) => {
  try {
    const usedCoupons = await db
      .selectFrom('coupons')
      .select(['code', 'used_at'])
      .where('is_used', '=', 1)
      .orderBy('used_at', 'desc')
      .execute();

    const worksheet = xlsx.utils.json_to_sheet(usedCoupons);
    const workbook = xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(workbook, worksheet, 'Used Coupons');

    const buffer = xlsx.write(workbook, { type: 'buffer', bookType: 'xlsx' });

    res.setHeader('Content-Disposition', `attachment; filename="used-coupons.xlsx"`);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buffer);
  } catch (error) {
    console.error('Error exporting coupons:', error);
    res.status(500).json({ error: 'Failed to export coupons.' });
  }
});


// Quick view API
app.get('/api/quickview/:sku', async (req, res) => {
  try {
    const sku = req.params.sku;
    console.log(`Quick view for SKU: ${sku}`);
    
    const variant = await db
      .selectFrom('variants')
      .leftJoin('jerseys', 'variants.jersey_id', 'jerseys.id')
      .leftJoin('teams', 'jerseys.team_id', 'teams.id')
      .select([
        'variants.id',
        'variants.jersey_id',
        'variants.size',
        'variants.sku',
        'variants.stock_quantity',
        'variants.low_stock_threshold',
        'jerseys.name as jersey_name',
        'jerseys.season',
        'jerseys.type',
        'jerseys.retail_price',
        'jerseys.image_path',
        'teams.name as team_name'
      ])
      .where('variants.sku', '=', sku)
      .executeTakeFirst();

    if (!variant) {
      res.status(404).json({ error: 'Product not found' });
      return;
    }

    // Get total stock for this jersey
    const totalStockResult = await db
      .selectFrom('variants')
      .select(db.fn.sum('stock_quantity').as('total'))
      .where('jersey_id', '=', variant.jersey_id!)
      .executeTakeFirst();

    const totalStockQuantity = Number(totalStockResult?.total || 0);

    const result = {
      ...variant,
      total_jersey_stock: totalStockQuantity,
      is_low_stock: variant.stock_quantity <= variant.low_stock_threshold
    };

    console.log('Quick view result:', result);
    res.json(result);
  } catch (error) {
    console.error('Error in quick view:', error);
    res.status(500).json({ error: 'Failed to get product info' });
  }
});

// Reports API
app.get('/api/reports/profitability', async (req, res) => {
  try {
    console.log('Generating profitability report');
    
    const inventory = await db
      .selectFrom('variants')
      .leftJoin('jerseys', 'variants.jersey_id', 'jerseys.id')
      .select([
        'variants.stock_quantity',
        'jerseys.cost_price',
        'jerseys.retail_price'
      ])
      .execute();

    let totalCost = 0;
    let totalRetail = 0;

    inventory.forEach(item => {
      const itemCost = item.stock_quantity * (item.cost_price || 0);
      const itemRetail = item.stock_quantity * (item.retail_price || 0);
      totalCost += itemCost;
      totalRetail += itemRetail;
    });

    const potentialProfit = totalRetail - totalCost;

    const result = {
      total_inventory_cost: totalCost,
      total_inventory_retail: totalRetail,
      potential_gross_profit: potentialProfit,
      profit_margin: totalRetail > 0 ? ((potentialProfit / totalRetail) * 100) : 0
    };

    console.log('Profitability report:', result);
    res.json(result);
  } catch (error) {
    console.error('Error generating profitability report:', error);
    res.status(500).json({ error: 'Failed to generate profitability report' });
  }
});

app.get('/api/reports/top-selling', async (req, res) => {
  try {
    const { period = '7' } = req.query;
    const daysAgo = parseInt(period as string);
    const startDate = new Date(Date.now() - daysAgo * 24 * 60 * 60 * 1000).toISOString();
    
    console.log(`Generating top selling report for last ${daysAgo} days`);
    
    const topSelling = await db
      .selectFrom('sales')
      .leftJoin('variants', 'sales.sku', 'variants.sku')
      .leftJoin('jerseys', 'variants.jersey_id', 'jerseys.id')
      .leftJoin('teams', 'jerseys.team_id', 'teams.id')
      .select([
        'sales.sku',
        'variants.size',
        'jerseys.name as jersey_name',
        'jerseys.season',
        'teams.name as team_name',
        db.fn.sum('sales.quantity').as('total_sold'),
        sql<number>`sum(sales.sale_price * sales.quantity)`.as('total_revenue')
      ])
      .where('sales.timestamp', '>=', startDate)
      .groupBy(['sales.sku'])
      .orderBy('total_sold', 'desc')
      .limit(10)
      .execute();

    console.log(`Found ${topSelling.length} top selling items`);
    res.json(topSelling);
  } catch (error) {
    console.error('Error generating top selling report:', error);
    res.status(500).json({ error: 'Failed to generate top selling report' });
  }
});

// Barcode generation
app.get('/api/barcodes/:sku', async (req, res) => {
  try {
    const sku = req.params.sku;
    console.log(`Generating barcode for SKU: ${sku}`);
    
    const barcodeUrl = await QRCode.toDataURL(sku, {
      width: 200,
      margin: 1,
      color: {
        dark: '#000000',
        light: '#FFFFFF'
      }
    });

    res.json({ barcode: barcodeUrl, sku });
  } catch (error) {
    console.error('Error generating barcode:', error);
    res.status(500).json({ error: 'Failed to generate barcode' });
  }
});

// Low stock alerts
app.get('/api/alerts/low-stock', async (req, res) => {
  try {
    console.log('Fetching low stock alerts');
    
    const lowStock = await db
      .selectFrom('variants')
      .leftJoin('jerseys', 'variants.jersey_id', 'jerseys.id')
      .leftJoin('teams', 'jerseys.team_id', 'teams.id')
      .select([
        'variants.sku',
        'variants.size',
        'variants.stock_quantity',
        'variants.low_stock_threshold',
        'jerseys.name as jersey_name',
        'teams.name as team_name'
      ])
      .where(sql`variants.stock_quantity <= variants.low_stock_threshold`)
      .execute();

    console.log(`Found ${lowStock.length} low stock items`);
    res.json(lowStock);
  } catch (error) {
    console.error('Error fetching low stock alerts:', error);
    res.status(500).json({ error: 'Failed to fetch low stock alerts' });
  }
});

// Export a function to start the server
export async function startServer(port: number) {
  try {
    if (process.env.NODE_ENV === 'production') {
      setupStaticServing(app);
    }
    server.listen(port, () => {
      console.log(`Hypebroo API Server with Socket.IO running on port ${port}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

// Start the server directly if this is the main module
if (import.meta.url === `file://${process.argv[1]}`) {
  console.log('Starting Hypebroo server...');
  startServer(parseInt(process.env.PORT || '3001'));
}
