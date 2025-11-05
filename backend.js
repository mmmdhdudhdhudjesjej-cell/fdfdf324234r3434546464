// backend.js - محدّث لـ Vercel مع التهيئة الصحيحة

const express = require('express');
const { Pool } = require('pg');
const cors = require('cors');
require('dotenv').config();

const app = express();

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ limit: '5mb', extended: true }));

app.use(cors({
  origin: '*',
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  credentials: true
}));

app.options('*', cors());

console.log('📊 DATABASE_URL موجود:', process.env.DATABASE_URL ? 'نعم' : 'لا');

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false
  },
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
  statement_timeout: 30000,
});

pool.on('error', (err) => {
  console.error('❌ Database pool error:', err.message);
});

let adminPassword = process.env.ADMIN_PASSWORD || 'Disha_2025';

// ✅ متغير تهيئة قاعدة البيانات
let dbInitialized = false;

async function initializeDB() {
  if (dbInitialized) {
    console.log('⏭️ قاعدة البيانات جاهزة بالفعل');
    return;
  }

  try {
    console.log('🔧 تهيئة قاعدة البيانات...');

    let client;
    try {
      client = await pool.connect();
      console.log('✅ اتصال تم بنجاح');
    } catch (connError) {
      console.error('❌ فشل الاتصال:', connError.message);
      return;
    }

    try {
      // ✅ حذف الجدول القديم أولاً
      await client.query('DROP TABLE IF EXISTS orders CASCADE');
      console.log('✅ تم حذف الجدول القديم');

      // ✅ إنشاء الجدول الجديد بكل الحقول
      await client.query(`
        CREATE TABLE orders (
          id SERIAL PRIMARY KEY,
          name VARCHAR(255) NOT NULL,
          phone VARCHAR(20) NOT NULL,
          email VARCHAR(255),
          package VARCHAR(255) NOT NULL,
          price NUMERIC(10, 2) NOT NULL,
          goal VARCHAR(255) NOT NULL,
          job_type VARCHAR(255) NOT NULL,
          job_description TEXT,
          training_days INTEGER NOT NULL,
          diseases TEXT,
          weight NUMERIC(5, 2),
          height INTEGER,
          status VARCHAR(50) DEFAULT 'pending',
          image_body_base64 TEXT,
          image_payment_base64 TEXT,
          image_inbody_base64 TEXT,
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
      `);

      console.log('✅ تم إنشاء جدول orders بنجاح');
      dbInitialized = true;

    } catch (tableError) {
      console.error('❌ خطأ في إنشاء الجدول:', tableError.message);
      dbInitialized = false;
    } finally {
      if (client) {
        client.release();
      }
    }
  } catch (error) {
    console.error('❌ خطأ في تهيئة قاعدة البيانات:', error.message);
    dbInitialized = false;
  }
}

// ✅ دالة التأكد من التهيئة
async function ensureDBInitialized() {
  if (!dbInitialized) {
    await initializeDB();
  }
}

// ========== Health Check ==========

app.get('/api/health', async (req, res) => {
  try {
    await ensureDBInitialized();
    res.json({
      status: 'OK',
      message: 'الخادم يعمل بشكل صحيح ✅',
      timestamp: new Date().toISOString(),
      env: process.env.VERCEL ? 'Vercel' : 'Local',
      dbInitialized: dbInitialized
    });
  } catch (error) {
    res.status(500).json({
      status: 'ERROR',
      message: 'خطأ في الخادم',
      error: error.message
    });
  }
});

// ========== Authentication ==========

app.post('/api/auth/verify', (req, res) => {
  try {
    const { password } = req.body;

    if (!password) {
      return res.status(400).json({ error: 'كلمة المرور مطلوبة' });
    }

    if (password === adminPassword) {
      console.log('✅ تسجيل دخول ناجح');
      res.json({ valid: true, message: 'كلمة المرور صحيحة' });
    } else {
      console.log('❌ محاولة تسجيل دخول فاشلة');
      res.status(401).json({ valid: false, message: 'كلمة المرور غير صحيحة' });
    }
  } catch (error) {
    console.error('❌ خطأ التحقق:', error.message);
    res.status(500).json({ error: 'خطأ في الخادم' });
  }
});

app.post('/api/auth/change-password', (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'جميع الحقول مطلوبة' });
    }

    if (currentPassword !== adminPassword) {
      return res.status(401).json({ error: 'كلمة المرور الحالية غير صحيحة' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' });
    }

    adminPassword = newPassword;
    console.log('✅ تم تغيير كلمة المرور');
    
    res.json({ success: true, message: 'تم تغيير كلمة المرور بنجاح' });
  } catch (error) {
    console.error('❌ خطأ في تغيير كلمة المرور:', error.message);
    res.status(500).json({ error: 'فشل تغيير كلمة المرور' });
  }
});

// ========== تنظيف Base64 ==========

function cleanBase64(base64String) {
  if (!base64String) return null;
  
  try {
    let cleaned = String(base64String).trim();
    
    if (cleaned.startsWith('data:image')) {
      cleaned = cleaned.replace(/^data:image\/[^;]+;base64,/, '');
    }
    
    if (cleaned.length < 50) {
      return null;
    }
    
    return cleaned;
  } catch (e) {
    console.warn('⚠️ خطأ في تنظيف Base64');
    return null;
  }
}

// ========== Orders API ==========

// إنشاء طلب جديد
app.post('/api/orders', async (req, res) => {
  await ensureDBInitialized();
  
  let client;
  
  try {
    client = await pool.connect();
    
    const body = req.body;
    
    console.log('📨 طلب جديد:', {
      الاسم: body.name,
      الهاتف: body.phone,
      الهدف: body.goal,
      نوع_العمل: body.job_type
    });

    // ✅ التحقق من البيانات المطلوبة
    const { name, phone, package: pkg, price, goal, job_type, training_days } = body;
    
    if (!name || !phone || !pkg || price === undefined || !goal || !job_type || !training_days) {
      return res.status(400).json({ 
        error: 'البيانات الإلزامية: الاسم والهاتف والباقة والسعر والهدف ونوع العمل وعدد أيام التمرين'
      });
    }

    // ✅ تنظيف البيانات
    const cleanName = String(name).trim();
    const cleanPhone = String(phone).trim();
    const cleanEmail = body.email ? String(body.email).trim() : null;
    const cleanPackage = String(pkg).trim();
    const cleanPrice = parseFloat(price);
    const cleanGoal = String(goal).trim();
    const cleanJobType = String(job_type).trim();
    const cleanJobDescription = body.job_description ? String(body.job_description).trim() : null;
    const cleanTrainingDays = parseInt(training_days);
    const cleanDiseases = body.diseases ? String(body.diseases).trim() : null;
    const cleanWeight = body.weight ? parseFloat(body.weight) : null;
    const cleanHeight = body.height ? parseInt(body.height) : null;

    // ✅ تنظيف الصور
    let imageBody = null;
    let imagePayment = null;
    let imageInbody = null;

    if (body.image_body) {
      imageBody = cleanBase64(body.image_body);
      if (imageBody && imageBody.length > 500000) {
        imageBody = null;
        console.warn('⚠️ صورة الجسم كبيرة جداً');
      }
    }

    if (body.image_payment) {
      imagePayment = cleanBase64(body.image_payment);
      if (imagePayment && imagePayment.length > 500000) {
        imagePayment = null;
        console.warn('⚠️ صورة التحويل كبيرة جداً');
      }
    }

    if (body.image_inbody) {
      imageInbody = cleanBase64(body.image_inbody);
      if (imageInbody && imageInbody.length > 500000) {
        imageInbody = null;
        console.warn('⚠️ صورة InBody كبيرة جداً');
      }
    }

    // ✅ إدراج الطلب
    const result = await client.query(
      `INSERT INTO orders 
       (name, phone, email, package, price, goal, job_type, job_description, 
        training_days, diseases, weight, height, image_body_base64, image_payment_base64, image_inbody_base64)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       RETURNING id, name, phone, email, package, price, created_at`,
      [
        cleanName,
        cleanPhone,
        cleanEmail,
        cleanPackage,
        cleanPrice,
        cleanGoal,
        cleanJobType,
        cleanJobDescription,
        cleanTrainingDays,
        cleanDiseases,
        cleanWeight,
        cleanHeight,
        imageBody,
        imagePayment,
        imageInbody
      ]
    );

    console.log('✅ تم إنشاء الطلب:', result.rows[0].id);
    
    res.status(201).json({
      success: true,
      message: 'تم حفظ الطلب بنجاح ✅',
      id: result.rows[0].id,
      order: result.rows[0]
    });

  } catch (error) {
    console.error('❌ خطأ في إنشاء الطلب:', error.message);
    
    let errorMessage = 'فشل في حفظ الطلب';
    
    if (error.message.includes('ECONNREFUSED')) {
      errorMessage = 'فشل الاتصال بقاعدة البيانات';
    }
    
    res.status(500).json({ 
      error: errorMessage,
      details: error.message
    });
  } finally {
    if (client) {
      client.release();
    }
  }
});

// الحصول على جميع الطلبات
app.get('/api/orders', async (req, res) => {
  await ensureDBInitialized();
  
  let client;
  
  try {
    client = await pool.connect();
    
    const result = await client.query(
      `SELECT 
        id, name, phone, email, package, price, goal, job_type, job_description,
        training_days, diseases, weight, height, status,
        image_body_base64 as image_body, 
        image_payment_base64 as image_payment,
        image_inbody_base64 as image_inbody,
        created_at
       FROM orders 
       ORDER BY created_at DESC 
       LIMIT 500`
    );
    
    const orders = result.rows.map(order => ({
      ...order,
      image_body_base64: order.image_body,
      image_payment_base64: order.image_payment,
      image_inbody_base64: order.image_inbody
    }));
    
    console.log('✅ تم جلب', orders.length, 'طلب');
    res.json(orders);
  } catch (error) {
    console.error('❌ خطأ في جلب الطلبات:', error.message);
    res.status(500).json({ error: 'فشل في جلب الطلبات' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

// الحصول على طلب واحد
app.get('/api/orders/:id', async (req, res) => {
  await ensureDBInitialized();
  
  let client;
  
  try {
    client = await pool.connect();
    
    const result = await client.query(
      `SELECT 
        id, name, phone, email, package, price, goal, job_type, job_description,
        training_days, diseases, weight, height, status,
        image_body_base64 as image_body, 
        image_payment_base64 as image_payment,
        image_inbody_base64 as image_inbody,
        created_at
       FROM orders 
       WHERE id = $1`,
      [req.params.id]
    );
    
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'الطلب غير موجود' });
    }
    
    const order = result.rows[0];
    res.json({
      ...order,
      image_body_base64: order.image_body,
      image_payment_base64: order.image_payment,
      image_inbody_base64: order.image_inbody
    });
  } catch (error) {
    console.error('❌ خطأ:', error.message);
    res.status(500).json({ error: 'فشل في جلب الطلب' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

// تحديث حالة الطلب
app.patch('/api/orders/:id/status', async (req, res) => {
  await ensureDBInitialized();
  
  let client;
  
  try {
    client = await pool.connect();
    
    const { status } = req.body;

    if (!status) {
      return res.status(400).json({ error: 'يجب تحديد الحالة' });
    }

    const result = await client.query(
      `UPDATE orders
       SET status = $1, updated_at = CURRENT_TIMESTAMP
       WHERE id = $2
       RETURNING id, name, phone, package, price, status`,
      [status, req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'الطلب غير موجود' });
    }

    console.log('✅ تم تحديث الحالة:', req.params.id, '->', status);
    res.json(result.rows[0]);
  } catch (error) {
    console.error('❌ خطأ:', error.message);
    res.status(500).json({ error: 'فشل التحديث' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

// حذف طلب
app.delete('/api/orders/:id', async (req, res) => {
  await ensureDBInitialized();
  
  let client;
  
  try {
    client = await pool.connect();
    
    const result = await client.query(
      'DELETE FROM orders WHERE id = $1 RETURNING id, name',
      [req.params.id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'الطلب غير موجود' });
    }

    console.log('✅ تم حذف الطلب:', req.params.id);
    res.json({ message: 'تم حذف الطلب بنجاح' });
  } catch (error) {
    console.error('❌ خطأ:', error.message);
    res.status(500).json({ error: 'فشل الحذف' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

// الإحصائيات
app.get('/api/stats', async (req, res) => {
  await ensureDBInitialized();
  
  let client;
  
  try {
    client = await pool.connect();
    
    const result = await client.query(`
      SELECT
        COUNT(*)::int as total,
        COUNT(CASE WHEN status = 'pending' THEN 1 END)::int as pending,
        COUNT(CASE WHEN status = 'processing' THEN 1 END)::int as processing,
        COUNT(CASE WHEN status = 'cancelled' THEN 1 END)::int as cancelled,
        COALESCE(SUM(CASE WHEN status = 'processing' THEN price ELSE 0 END), 0)::float as revenue
      FROM orders
    `);
    
    res.json(result.rows[0]);
  } catch (error) {
    console.error('❌ خطأ:', error.message);
    res.status(500).json({ error: 'فشل في جلب الإحصائيات' });
  } finally {
    if (client) {
      client.release();
    }
  }
});

// Error Handling
app.use((err, req, res, next) => {
  console.error('🚨 خطأ:', err.message);
  res.status(500).json({ error: 'خطأ في الخادم' });
});

app.use((req, res) => {
  res.status(404).json({ error: 'المسار غير موجود' });
});

// Server Startup
if (process.env.VERCEL) {
  console.log('🚀 تشغيل على Vercel');
  module.exports = app;
} else {
  const PORT = process.env.PORT || 5000;
  app.listen(PORT, () => {
    console.log(`🚀 الخادم يعمل: http://localhost:${PORT}`);
  });
}

module.exports = app;