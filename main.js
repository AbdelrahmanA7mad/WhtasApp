const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const express = require('express');
const multer = require('multer');
const fs = require('fs');
const path = require('path');
const qrcode = require('qrcode-terminal');
const QRCode = require('qrcode');
const app = express();
const port = 3000;

let latestQr = null;

// إعداد multer مع دعم أنواع ملفات متعددة
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        const uploadsDir = 'uploads/';
        if (!fs.existsSync(uploadsDir)) {
            fs.mkdirSync(uploadsDir, { recursive: true });
        }
        cb(null, uploadsDir);
    },
    filename: function (req, file, cb) {
        const timestamp = Date.now();
        const originalName = file.originalname;
        const extension = path.extname(originalName);
        const baseName = path.basename(originalName, extension);
        cb(null, `${baseName}_${timestamp}${extension}`);
    }
});

const upload = multer({ 
    storage: storage,
    limits: {
        fileSize: 16 * 1024 * 1024 // 16MB للصور والملفات
    },
    fileFilter: (req, file, cb) => {
        // دعم أنواع ملفات متعددة
        const allowedTypes = [
            'application/pdf',
            'image/jpeg',
            'image/jpg', 
            'image/png',
            'image/gif',
            'image/webp',
            'application/msword',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.ms-excel',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        ];
        
        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('نوع الملف غير مدعوم. الأنواع المسموحة: PDF, JPG, PNG, GIF, DOC, DOCX, XLS, XLSX'));
        }
    }
});

const client = new Client({
    authStrategy: new LocalAuth(),
    puppeteer: {
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox']
    }
});

client.on('qr', (qr) => {
    latestQr = qr;
    console.log(`❕ تم توليد QR — افتح http://localhost:${port} للمسح`);
});

client.on('ready', () => {
    console.log('✅ WhatsApp Client جاهز');
    latestQr = null;
});

client.on('disconnected', (reason) => {
    console.log('❌ تم قطع الاتصال:', reason);
});

client.initialize();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// صفحة ويب بسيطة لعرض كود الـ QR
app.get('/', async (req, res) => {
    const isReady = await client.getState().then(s => s === 'CONNECTED').catch(() => false);
    const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>مسح كود واتساب</title>
  <style>
    body { font-family: system-ui, sans-serif; background:#f8fafc; color:#0f172a; display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0; }
    .card { background:#ffffff; border:1px solid #e5e7eb; border-radius:16px; padding:24px; width: min(420px, 92vw); box-shadow: 0 8px 24px rgba(15,23,42,0.06); }
    h1 { font-size:20px; margin:0 0 12px; color:#111827; }
    p { margin: 8px 0 16px; color:#334155; }
    .qr { display:flex; align-items:center; justify-content:center; background:#f1f5f9; border:1px solid #e2e8f0; border-radius:12px; padding:12px; min-height:320px; }
    img { width:300px; height:300px; image-rendering: pixelated; }
    .ok { color:#16a34a; font-weight:600; }
    .warn { color:#b45309; font-weight:600; }
    .row { display:flex; align-items:center; justify-content:space-between; gap:12px; }
    button { background:#f8fafc; color:#0f172a; border:1px solid #e2e8f0; padding:8px 12px; border-radius:8px; cursor:pointer; }
    button:hover { background:#eef2f7; }
  </style>
  <script>
    async function refresh() {
      try {
        const s = await fetch('/status').then(r => r.json());
        const statusEl = document.getElementById('status');
        if (s.connected) {
          statusEl.textContent = 'متصل';
          statusEl.className = 'ok';
          document.getElementById('qrbox').innerHTML = '<p class="ok">✅ تم الاتصال بواتساب. يمكنك إغلاق هذه الصفحة.</p>';
          return;
        } else {
          statusEl.textContent = 'بانتظار المسح';
          statusEl.className = 'warn';
          const img = document.getElementById('qrimg');
          if (img) {
            img.src = '/qr.png?ts=' + Date.now();
          }
        }
      } catch {}
    }
    setInterval(refresh, 2500);
    window.addEventListener('load', refresh);
  </script>
  </head>
<body>
  <div class="card">
    <h1>مسح كود واتساب</h1>
    <div class="row">
      <p>الحالة: <span id="status" class="warn">جارِ التحضير...</span></p>
      <button onclick="refresh()">تحديث</button>
    </div>
    <div id="qrbox" class="qr">
      ${isReady ? '<p class="ok">✅ تم الاتصال بواتساب. يمكنك إغلاق هذه الصفحة.</p>' : '<img id="qrimg" alt="QR" src="/qr.png" />'}
    </div>
  </div>
</body>
</html>`;
    res.set('Content-Type', 'text/html; charset=utf-8').send(html);
});

// صورة QR كـ PNG
app.get('/qr.png', async (req, res) => {
    try {
        if (!latestQr) {
            res.status(404).set('Content-Type', 'text/plain; charset=utf-8').send('QR غير متاح حالياً');
            return;
        }
        const buffer = await QRCode.toBuffer(latestQr, { type: 'png', width: 300, errorCorrectionLevel: 'M' });
        res.set('Content-Type', 'image/png').send(buffer);
    } catch (e) {
        res.status(500).set('Content-Type', 'text/plain; charset=utf-8').send('خطأ في توليد الصورة');
    }
});

// إرسال جماعي مع ملف أو صورة
app.post('/send-bulk-with-file', upload.single('file'), async (req, res) => {
    try {
        console.log('📨 طلب جديد للإرسال الجماعي مع ملف...');
        
        const phones = req.body.phones; // مصفوفة أرقام الهواتف
        const customerData = JSON.parse(req.body.customerData || '[]');
        const personalizedMessages = JSON.parse(req.body.personalizedMessages || '[]');
        
        if (!phones) {
            return res.status(400).json({ 
                success: false, 
                message: '❌ أرقام الهواتف مطلوبة' 
            });
        }

        const phoneList = Array.isArray(phones) ? phones : phones.split(',').map(p => p.trim());
        
        if (!req.file) {
            return res.status(400).json({ 
                success: false, 
                message: '❌ لم يتم رفع أي ملف' 
            });
        }

        const filePath = req.file.path;
        const originalName = req.file.originalname;
        
        console.log('📄 معلومات الملف:', {
            originalName: originalName,
            size: req.file.size,
            path: filePath,
            mimetype: req.file.mimetype
        });

        const results = [];
        let successCount = 0;
        let failCount = 0;

        // إرسال لكل رقم هاتف
        for (let i = 0; i < phoneList.length; i++) {
            const phone = phoneList[i];
            try {
                let formattedPhone = phone.replace(/\s+/g, '');
                
                // تنسيق رقم الهاتف
                if (formattedPhone.startsWith('01') && formattedPhone.length === 11) {
                    formattedPhone = '2' + formattedPhone;
                } else if (formattedPhone.startsWith('0') && formattedPhone.length === 11) {
                    formattedPhone = '2' + formattedPhone.slice(1);
                } else if (!formattedPhone.startsWith('2')) {
                    formattedPhone = '2' + formattedPhone;
                }

                const fullPhone = `${formattedPhone}@c.us`;
                
                // التحقق من وجود الملف
                if (!fs.existsSync(filePath)) {
                    throw new Error('الملف غير موجود');
                }

                // إنشاء MediaMessage
                const media = MessageMedia.fromFilePath(filePath);
                if (!media.mimetype) {
                    media.mimetype = req.file.mimetype;
                }
                media.filename = originalName;

                // استخدام الرسالة المخصصة للعميل الحالي
                const personalizedMessage = personalizedMessages[i] || req.body.message || "رسالة من شركتنا";
                
                // إرسال الرسالة النصية أولاً
                await client.sendMessage(fullPhone, personalizedMessage);
                
                // ثم إرسال الملف
                await client.sendMessage(fullPhone, media);
                
                results.push({
                    phone: formattedPhone,
                    status: 'success',
                    message: 'تم الإرسال بنجاح'
                });
                
                successCount++;
                console.log(`✅ تم إرسال الرسالة إلى ${formattedPhone}: ${personalizedMessage.substring(0, 50)}...`);
                
                // تأخير صغير بين الرسائل لتجنب الحظر
                await new Promise(resolve => setTimeout(resolve, 2000));
                
            } catch (error) {
                results.push({
                    phone: phone,
                    status: 'failed',
                    message: error.message
                });
                
                failCount++;
                console.log(`❌ فشل إرسال الرسالة إلى ${phone}: ${error.message}`);
            }
        }

        // حذف الملف المؤقت
        setTimeout(() => {
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
                console.log('🗑️ تم حذف الملف المؤقت');
            }
        }, 10000);

        res.json({
            success: true,
            message: `تم إرسال ${successCount} رسالة بنجاح من أصل ${phoneList.length}`,
            results: results,
            summary: {
                total: phoneList.length,
                success: successCount,
                failed: failCount
            }
        });

    } catch (err) {
        console.error('❌ خطأ عام:', err);
        
        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlinkSync(req.file.path);
        }
        
        res.status(500).json({
            success: false,
            message: '❌ خطأ في السيرفر',
            error: err.message
        });
    }
});

// إرسال جماعي نصي فقط
app.post('/send-bulk-message', upload.none(), async (req, res) => {
    try {
        console.log('📨 طلب جديد للإرسال الجماعي النصي...');
        
        const phones = req.body.phones;
        const customerData = JSON.parse(req.body.customerData || '[]');
        const personalizedMessages = JSON.parse(req.body.personalizedMessages || '[]');
        
        if (!phones) {
            return res.status(400).json({
                success: false,
                message: '❌ أرقام الهواتف مطلوبة'
            });
        }

        const phoneList = Array.isArray(phones) ? phones : phones.split(',').map(p => p.trim());
        
        const results = [];
        let successCount = 0;
        let failCount = 0;

        for (let i = 0; i < phoneList.length; i++) {
            const phone = phoneList[i];
            try {
                let formattedPhone = phone.replace(/\s+/g, '');
                
                if (formattedPhone.startsWith('01') && formattedPhone.length === 11) {
                    formattedPhone = '2' + formattedPhone;
                } else if (formattedPhone.startsWith('0') && formattedPhone.length === 11) {
                    formattedPhone = '2' + formattedPhone.slice(1);
                } else if (!formattedPhone.startsWith('2')) {
                    formattedPhone = '2' + formattedPhone;
                }

                const fullPhone = `${formattedPhone}@c.us`;
                
                // استخدام الرسالة المخصصة للعميل الحالي
                const personalizedMessage = personalizedMessages[i] || req.body.message || "رسالة من شركتنا";
                
                await client.sendMessage(fullPhone, personalizedMessage);
                
                results.push({
                    phone: formattedPhone,
                    status: 'success',
                    message: 'تم الإرسال بنجاح'
                });
                
                successCount++;
                console.log(`✅ تم إرسال الرسالة إلى ${formattedPhone}: ${personalizedMessage.substring(0, 50)}...`);
                
                // تأخير صغير بين الرسائل
                await new Promise(resolve => setTimeout(resolve, 1500));
                
            } catch (error) {
                results.push({
                    phone: phone,
                    status: 'failed',
                    message: error.message
                });
                
                failCount++;
                console.log(`❌ فشل إرسال الرسالة إلى ${phone}: ${error.message}`);
            }
        }

        res.json({
            success: true,
            message: `تم إرسال ${successCount} رسالة بنجاح من أصل ${phoneList.length}`,
            results: results,
            summary: {
                total: phoneList.length,
                success: successCount,
                failed: failCount
            }
        });

    } catch (err) {
        console.error('❌ خطأ عام:', err);
        
        res.status(500).json({
            success: false,
            message: '❌ خطأ في السيرفر',
            error: err.message
        });
    }
});

// إرسال فاتورة PDF
app.post('/send-invoice', upload.single('invoice'), async (req, res) => {
    try {
        console.log('📨 طلب جديد لإرسال فاتورة...');
        
        const { phone, customerName, message } = req.body;
        
        if (!phone) {
            return res.status(400).json({ 
                success: false, 
                message: '❌ رقم الهاتف مطلوب' 
            });
        }

        if (!req.file) {
            return res.status(400).json({ 
                success: false, 
                message: '❌ لم يتم رفع ملف الفاتورة' 
            });
        }

        let formattedPhone = phone.replace(/\s+/g, '');
        
        // تنسيق رقم الهاتف
        if (formattedPhone.startsWith('01') && formattedPhone.length === 11) {
            formattedPhone = '2' + formattedPhone;
        } else if (formattedPhone.startsWith('0') && formattedPhone.length === 11) {
            formattedPhone = '2' + formattedPhone.slice(1);
        } else if (!formattedPhone.startsWith('2')) {
            formattedPhone = '2' + formattedPhone;
        }

        const fullPhone = `${formattedPhone}@c.us`;
        const filePath = req.file.path;
        const originalName = req.file.originalname;
        
        console.log('📄 معلومات الفاتورة:', {
            phone: formattedPhone,
            customerName: customerName,
            originalName: originalName,
            size: req.file.size
        });

        // إنشاء MediaMessage
        const media = MessageMedia.fromFilePath(filePath);
        if (!media.mimetype) {
            media.mimetype = 'application/pdf';
        }
        media.filename = originalName;

        // إرسال الرسالة النصية أولاً
        const textMessage = message || `مرحباً ${customerName || 'عزيزي العميل'}،\n\nيرجى الاطلاع على فاتورتك المرفقة.\n\nشكراً لثقتك بنا! 🙏`;
        await client.sendMessage(fullPhone, textMessage);
        
        // ثم إرسال الفاتورة
        await client.sendMessage(fullPhone, media);
        
        console.log(`✅ تم إرسال الفاتورة إلى ${formattedPhone}`);

        // حذف الملف المؤقت
        setTimeout(() => {
            if (fs.existsSync(filePath)) {
                fs.unlinkSync(filePath);
                console.log('🗑️ تم حذف الملف المؤقت');
            }
        }, 10000);

        res.json({
            success: true,
            message: `تم إرسال الفاتورة إلى ${formattedPhone} بنجاح`
        });

    } catch (err) {
        console.error('❌ خطأ في إرسال الفاتورة:', err);
        
        if (req.file && fs.existsSync(req.file.path)) {
            fs.unlinkSync(req.file.path);
        }
        
        res.status(500).json({
            success: false,
            message: '❌ خطأ في إرسال الفاتورة',
            error: err.message
        });
    }
});

// إرسال رسالة نصية
app.post('/send-message', upload.none(), async (req, res) => {
    try {
        console.log('📨 طلب جديد لإرسال رسالة...');
        
        const { phone, message } = req.body;
        
        if (!phone || !message) {
            return res.status(400).json({
                success: false,
                message: '❌ رقم الهاتف والرسالة مطلوبان'
            });
        }

        let formattedPhone = phone.replace(/\s+/g, '');
        
        if (formattedPhone.startsWith('01') && formattedPhone.length === 11) {
            formattedPhone = '2' + formattedPhone;
        } else if (formattedPhone.startsWith('0') && formattedPhone.length === 11) {
            formattedPhone = '2' + formattedPhone.slice(1);
        } else if (!formattedPhone.startsWith('2')) {
            formattedPhone = '2' + formattedPhone;
        }

        const fullPhone = `${formattedPhone}@c.us`;
        
        await client.sendMessage(fullPhone, message);
        
        console.log(`✅ تم إرسال الرسالة إلى ${formattedPhone}`);

        res.json({
            success: true,
            message: `تم إرسال الرسالة إلى ${formattedPhone} بنجاح`
        });

    } catch (err) {
        console.error('❌ خطأ في إرسال الرسالة:', err);
        
        res.status(500).json({
            success: false,
            message: '❌ خطأ في إرسال الرسالة',
            error: err.message
        });
    }
});

// endpoint للتحقق من حالة الاتصال
app.get('/status', async (req, res) => {
    try {
        const state = await client.getState();
        res.json({ 
            connected: state === 'CONNECTED',
            state: state
        });
    } catch (err) {
        res.json({ 
            connected: false,
            error: err.message
        });
    }
});
app.listen(port, () => {
    console.log(`🚀 السيرفر شغال على http://localhost:${port}`);
    console.log(`📊 للتحقق من الحالة: http://localhost:${port}/status`);
    console.log(`📨 لإرسال فواتير: POST http://localhost:${port}/send-invoice`);
    console.log(`💬 لإرسال رسائل: POST http://localhost:${port}/send-message`);
    console.log(`📤 للإرسال الجماعي مع ملف: POST http://localhost:${port}/send-bulk-with-file`);
    console.log(`📢 للإرسال الجماعي نصي: POST http://localhost:${port}/send-bulk-message`);
});