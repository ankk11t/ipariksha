/**
 * iPariksha — Vercel Serverless 2-Way Doubt Email Relay
 * Uses RESEND_API_KEY (and optional EMAIL_FROM) from Vercel Environment Variables.
 */

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'Method not allowed' });
  }

  let payload = req.body;
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch (_) {
      payload = null;
    }
  }

  if (!payload || typeof payload !== 'object') {
    return res.status(400).json({ ok: false, error: 'Invalid JSON body' });
  }

  const {
    direction = 'student_to_teacher',
    toEmail = '',
    replyToEmail = '',
    senderName = 'iPariksha User',
    recipientName = '',
    batchLabel = 'Classroom',
    subject = '',
    body = ''
  } = payload;

  const cleanTo = String(toEmail).trim();
  const cleanReplyTo = String(replyToEmail).trim();
  const cleanSubject = String(subject).trim().slice(0, 160);
  const cleanBody = String(body).trim().slice(0, 4000);

  if (!isValidEmail(cleanTo) || !cleanSubject || !cleanBody) {
    return res.status(400).json({
      ok: false,
      error: 'Valid recipient email, subject, and message are required.'
    });
  }

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    return res.status(200).json({
      ok: false,
      configured: false,
      reason: 'RESEND_API_KEY is not configured in Vercel environment variables.'
    });
  }

  const fromEmail = process.env.EMAIL_FROM || 'iPariksha <onboarding@resend.dev>';
  const isToTeacher = direction === 'student_to_teacher';
  const emailSubject = isToTeacher
    ? `[iPariksha Doubt · ${batchLabel}] ${cleanSubject}`
    : `[iPariksha Reply · ${batchLabel}] ${cleanSubject}`;

  const heading = isToTeacher ? 'New Student Doubt' : 'Teacher Response to Your Doubt';
  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:8px;color:#0f172a;">
      <p style="margin:0 0 8px;font-size:12px;font-weight:700;color:#1d4ed8;text-transform:uppercase;letter-spacing:0.06em;">iPariksha · ${escapeHtml(batchLabel)}</p>
      <h2 style="margin:0 0 16px;font-size:20px;">${escapeHtml(heading)}</h2>
      <p style="margin:0 0 8px;"><strong>${isToTeacher ? 'Student' : 'Teacher'}:</strong> ${escapeHtml(senderName)}${isValidEmail(cleanReplyTo) ? ` (${escapeHtml(cleanReplyTo)})` : ''}</p>
      ${recipientName ? `<p style="margin:0 0 8px;"><strong>To:</strong> ${escapeHtml(recipientName)}</p>` : ''}
      <p style="margin:0 0 14px;"><strong>Topic:</strong> ${escapeHtml(cleanSubject)}</p>
      <div style="background:#f8fafc;border-left:4px solid #1d4ed8;padding:14px 16px;border-radius:4px;white-space:pre-wrap;line-height:1.55;">${escapeHtml(cleanBody)}</div>
      <p style="margin:18px 0 0;font-size:12px;color:#64748b;">Sent from iPariksha Private Doubts.</p>
    </div>
  `;

  try {
    const resendPayload = {
      from: fromEmail,
      to: [cleanTo],
      subject: emailSubject,
      html
    };
    if (isValidEmail(cleanReplyTo)) {
      resendPayload.reply_to = cleanReplyTo;
    }

    const upstream = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(resendPayload)
    });

    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      return res.status(upstream.status).json({
        ok: false,
        error: data.message || `Email provider returned ${upstream.status}`
      });
    }

    return res.status(200).json({ ok: true, id: data.id || null });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || 'Email relay failed' });
  }
};
