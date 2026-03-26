const nodemailer = require("nodemailer");

function isEmailEnabled() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_PORT && process.env.SMTP_FROM);
}

function createTransporter() {
  if (!isEmailEnabled()) {
    return null;
  }

  const secure = String(process.env.SMTP_SECURE || "false").toLowerCase() === "true";
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT),
    secure,
    auth:
      process.env.SMTP_USER && process.env.SMTP_PASS
        ? {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS,
          }
        : undefined,
  });
}

async function sendRequestStatusEmail({ to, employeeName, requestType, requestId, status, adminComment }) {
  const transporter = createTransporter();
  if (!transporter) {
    return false;
  }

  const subject = `[Office Portal] ${requestType} request #${requestId} is ${status}`;
  const html = `
    <p>Hello ${employeeName},</p>
    <p>Your <strong>${requestType}</strong> request <strong>#${requestId}</strong> has been updated.</p>
    <p><strong>Status:</strong> ${status}</p>
    <p><strong>Admin Comment:</strong> ${adminComment || "-"}</p>
    <p>Please login to the Office Service Portal for full details.</p>
  `;

  await transporter.sendMail({
    from: process.env.SMTP_FROM,
    to,
    subject,
    html,
  });

  return true;
}

module.exports = {
  isEmailEnabled,
  sendRequestStatusEmail,
};