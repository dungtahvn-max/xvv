
console.log("Checking environment variables...");
const required = [
  "GEMINI_API_KEY",
  "JWT_SECRET",
  "SMTP_HOST",
  "SMTP_PORT",
  "SMTP_USER",
  "SMTP_PASS",
  "SMTP_FROM"
];

required.forEach(key => {
  if (process.env[key]) {
    console.log(`✅ ${key} is set.`);
  } else {
    console.log(`❌ ${key} is NOT set.`);
  }
});
