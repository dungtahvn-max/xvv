import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import multer from "multer";
import * as xlsx from "xlsx";
import db from "./src/db";
import { sendEmail } from "./src/mailer";

const upload = multer({ dest: "uploads/" });
const JWT_SECRET = process.env.JWT_SECRET || "supersecret";

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json());

  // --- AUTH ROUTES ---

  app.post("/api/auth/check-email", (req, res) => {
    const { email } = req.body;
    // Check both email and username
    const user = db.prepare("SELECT * FROM users WHERE email = ? OR username = ?").get(email, email) as any;

    if (!user) {
      return res.status(404).json({ message: "Tài khoản không tồn tại trong hệ thống." });
    }

    if (!user.password) {
      // First time login - Generate OTP
      const otp = Math.floor(100000 + Math.random() * 900000).toString();
      const expiry = new Date(Date.now() + 10 * 60 * 1000).toISOString(); // 10 mins

      db.prepare("UPDATE users SET otp_code = ?, otp_expiry = ? WHERE id = ?").run(otp, expiry, user.id);

      if (user.email) {
        sendEmail(user.email, "Mã xác thực OTP - Quản lý xoay vòng vốn", `<p>Chào ${user.fullname}, mã OTP của bạn là: <b>${otp}</b>. Mã có hiệu lực trong 10 phút.</p>`);
      }

      return res.json({ flow: "otp", message: "Mã OTP đã được gửi qua email." });
    }

    return res.json({ flow: "password" });
  });

  app.post("/api/auth/verify-otp", (req, res) => {
    const { email, otp } = req.body;
    const user = db.prepare("SELECT * FROM users WHERE (email = ? OR username = ?) AND otp_code = ?").get(email, email, otp) as any;

    if (!user) {
      return res.status(400).json({ message: "Mã OTP không chính xác." });
    }

    if (new Date(user.otp_expiry) < new Date()) {
      return res.status(400).json({ message: "Mã OTP đã hết hạn." });
    }

    // Clear OTP and return success
    db.prepare("UPDATE users SET otp_code = NULL, otp_expiry = NULL WHERE id = ?").run(user.id);
    return res.json({ message: "Xác thực thành công. Vui lòng tạo mật khẩu mới." });
  });

  app.post("/api/auth/setup-password", async (req, res) => {
    const { email, password } = req.body;
    const hashedPassword = await bcrypt.hash(password, 10);

    db.prepare("UPDATE users SET password = ?, is_active = 1 WHERE email = ? OR username = ?").run(hashedPassword, email, email);

    const user = db.prepare("SELECT * FROM users WHERE email = ? OR username = ?").get(email, email) as any;
    const token = jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: "7d" });

    res.json({ token, user: { id: user.id, fullname: user.fullname, email: user.email, username: user.username, role: user.role } });
  });

  app.post("/api/auth/login", async (req, res) => {
    const { email, password } = req.body;
    const user = db.prepare("SELECT * FROM users WHERE email = ? OR username = ?").get(email, email) as any;

    if (!user || !user.password) {
      return res.status(400).json({ message: "Thông tin đăng nhập không chính xác." });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Thông tin đăng nhập không chính xác." });
    }

    const token = jwt.sign({ id: user.id, role: user.role }, JWT_SECRET, { expiresIn: "7d" });
    res.json({ token, user: { id: user.id, fullname: user.fullname, email: user.email, username: user.username, role: user.role } });
  });

  // --- MIDDLEWARE ---
  const authenticate = (req: any, res: any, next: any) => {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) return res.status(401).json({ message: "Unauthorized" });

    try {
      const decoded = jwt.verify(token, JWT_SECRET);
      req.user = decoded;
      next();
    } catch (err) {
      res.status(401).json({ message: "Invalid token" });
    }
  };

  // --- ADMIN ROUTES ---

  app.get("/api/admin/day-von", authenticate, (req: any, res) => {
    const groups = db.prepare("SELECT * FROM day_von").all();
    res.json(groups);
  });

  app.post("/api/admin/day-von", authenticate, (req: any, res) => {
    if (req.user.role !== "admin") return res.status(403).json({ message: "Forbidden" });
    const { name, start_date, end_date, member_count, monthly_amount, min_bid_amount } = req.body;
    const result = db.prepare("INSERT INTO day_von (name, start_date, end_date, member_count, monthly_amount, min_bid_amount) VALUES (?, ?, ?, ?, ?, ?)").run(name, start_date, end_date, member_count, monthly_amount, min_bid_amount);
    res.json({ id: result.lastInsertRowid });
  });

  app.delete("/api/admin/day-von/:id", authenticate, (req: any, res) => {
    if (req.user.role !== "admin") return res.status(403).json({ message: "Forbidden" });
    db.prepare("DELETE FROM day_von WHERE id = ?").run(req.params.id);
    res.json({ message: "Deleted" });
  });

  app.post("/api/admin/day-von/:id/import", authenticate, upload.single("file"), (req: any, res) => {
    if (req.user.role !== "admin") return res.status(403).json({ message: "Forbidden" });
    const groupId = req.params.id;
    const workbook = xlsx.readFile(req.file.path);
    const sheetName = workbook.SheetNames[0];
    const data = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName]) as any[];

    for (const row of data) {
      const fullname = row["Họ và tên"];
      const email = row["Email"];
      const receivedDate = row["Tháng năm nhận vốn"];
      const bidAmount = row["Số tiền kêu vốn"];
      const totalReceived = row["Tổng tiền nhận"];

      let user = db.prepare("SELECT id FROM users WHERE email = ?").get(email) as any;
      if (!user) {
        const result = db.prepare("INSERT INTO users (fullname, email) VALUES (?, ?)").run(fullname, email);
        user = { id: result.lastInsertRowid };
      }

      db.prepare("INSERT INTO thanh_vien_day_von (user_id, day_von_id, role_in_group, received_date, bid_amount, total_received) VALUES (?, ?, ?, ?, ?, ?)").run(
        user.id,
        groupId,
        "member",
        receivedDate || null,
        bidAmount || null,
        totalReceived || null
      );
    }

    res.json({ message: "Imported successfully" });
  });

  // --- MANAGER ROUTES ---

  app.get("/api/groups/:id/members", authenticate, (req, res) => {
    const members = db.prepare(`
      SELECT u.id, u.fullname, u.email, tv.role_in_group, tv.received_date, tv.bid_amount, tv.total_received
      FROM users u
      JOIN thanh_vien_day_von tv ON u.id = tv.user_id
      WHERE tv.day_von_id = ?
    `).all(req.params.id);
    res.json(members);
  });

  app.post("/api/groups/:id/toggle-bidding", authenticate, (req: any, res) => {
    const { monthYear, status } = req.body;
    const phien = db.prepare("SELECT id FROM phien_keu_von WHERE day_von_id = ? AND month_year = ?").get(req.params.id, monthYear) as any;

    if (phien) {
      db.prepare("UPDATE phien_keu_von SET status = ? WHERE id = ?").run(status, phien.id);
    } else {
      db.prepare("INSERT INTO phien_keu_von (day_von_id, month_year, status) VALUES (?, ?, ?)").run(req.params.id, monthYear, status);
    }

    if (status === "open") {
      // Notify members who haven't received funds
      const members = db.prepare(`
        SELECT u.email FROM users u
        JOIN thanh_vien_day_von tv ON u.id = tv.user_id
        WHERE tv.day_von_id = ? AND tv.received_date IS NULL
      `).all(req.params.id) as any[];

      members.forEach(m => {
        sendEmail(m.email, "Mở đợt kêu vốn mới", `<p>Đợt kêu vốn tháng ${monthYear} đã được mở. Vui lòng vào ứng dụng để nhập số tiền.</p>`);
      });
    }

    res.json({ message: "Status updated" });
  });

  app.get("/api/groups/:id/bids/:monthYear", authenticate, (req, res) => {
    const bids = db.prepare(`
      SELECT u.fullname, c.bid_amount, c.created_at, u.id as user_id
      FROM chi_tiet_keu_von c
      JOIN users u ON c.user_id = u.id
      JOIN phien_keu_von p ON c.phien_id = p.id
      WHERE p.day_von_id = ? AND p.month_year = ?
      ORDER BY c.bid_amount DESC, c.created_at ASC
    `).all(req.params.id, req.params.monthYear);
    res.json(bids);
  });

  app.post("/api/groups/:id/chot-keu-von", authenticate, (req: any, res) => {
    const { monthYear } = req.body;
    const group = db.prepare("SELECT * FROM day_von WHERE id = ?").get(req.params.id) as any;
    const winner = db.prepare(`
      SELECT u.id, u.fullname, c.bid_amount, u.email
      FROM chi_tiet_keu_von c
      JOIN users u ON c.user_id = u.id
      JOIN phien_keu_von p ON c.phien_id = p.id
      WHERE p.day_von_id = ? AND p.month_year = ?
      ORDER BY c.bid_amount DESC, c.created_at ASC
      LIMIT 1
    `).get(req.params.id, monthYear) as any;

    if (!winner) return res.status(400).json({ message: "Không có ai kêu vốn." });

    // Calculate total received
    const receivedCount = db.prepare("SELECT COUNT(*) as count FROM thanh_vien_day_von WHERE day_von_id = ? AND received_date IS NOT NULL").get(req.params.id) as any;
    const count = receivedCount.count;

    // Formula: (Số người đã nhận trước đó) * (Số tiền đóng mỗi kỳ) + ((Tổng số thành viên) - (Số người đã nhận trước đó) - 1) * ((Số tiền đóng mỗi kỳ) - (Số tiền kêu vốn tháng đó))
    const totalReceived = (count * group.monthly_amount) + (group.member_count - count - 1) * (group.monthly_amount - winner.bid_amount);

    db.prepare(`
      UPDATE thanh_vien_day_von
      SET received_date = ?, bid_amount = ?, total_received = ?
      WHERE user_id = ? AND day_von_id = ?
    `).run(monthYear, winner.bid_amount, totalReceived, winner.id, req.params.id);

    db.prepare("UPDATE phien_keu_von SET status = 'closed' WHERE day_von_id = ? AND month_year = ?").run(req.params.id, monthYear);

    // Notify all members
    const allMembers = db.prepare(`
      SELECT u.email FROM users u
      JOIN thanh_vien_day_von tv ON u.id = tv.user_id
      WHERE tv.day_von_id = ?
    `).all(req.params.id) as any[];

    allMembers.forEach(m => {
      sendEmail(m.email, "Kết quả chốt kêu vốn", `<p>Chúc mừng ${winner.fullname} đã nhận vốn tháng ${monthYear} với số tiền kêu là ${winner.bid_amount}. Tổng thực lãnh: ${totalReceived}.</p>`);
    });

    res.json({ message: "Chốt thành công", winner });
  });

  // --- MEMBER ROUTES ---

  app.post("/api/groups/:id/bid", authenticate, (req: any, res) => {
    const { monthYear, bidAmount } = req.body;
    const group = db.prepare("SELECT * FROM day_von WHERE id = ?").get(req.params.id) as any;

    if (bidAmount < group.min_bid_amount) {
      return res.status(400).json({ message: `Số tiền kêu phải ít nhất là ${group.min_bid_amount}` });
    }

    const phien = db.prepare("SELECT id, status FROM phien_keu_von WHERE day_von_id = ? AND month_year = ?").get(req.params.id, monthYear) as any;
    if (!phien || phien.status !== "open") {
      return res.status(400).json({ message: "Phiên kêu vốn đang đóng." });
    }

    // Check if already bid
    const existing = db.prepare("SELECT id FROM chi_tiet_keu_von WHERE phien_id = ? AND user_id = ?").get(phien.id, req.user.id);
    if (existing) {
      db.prepare("UPDATE chi_tiet_keu_von SET bid_amount = ?, created_at = CURRENT_TIMESTAMP WHERE id = ?").run(bidAmount, (existing as any).id);
    } else {
      db.prepare("INSERT INTO chi_tiet_keu_von (phien_id, user_id, bid_amount) VALUES (?, ?, ?)").run(phien.id, req.user.id, bidAmount);
    }

    res.json({ message: "Đã gửi số tiền kêu vốn." });
  });

  app.get("/api/user/groups", authenticate, (req: any, res) => {
    const groups = db.prepare(`
      SELECT d.*, tv.role_in_group, tv.received_date, tv.bid_amount, tv.total_received
      FROM day_von d
      JOIN thanh_vien_day_von tv ON d.id = tv.day_von_id
      WHERE tv.user_id = ?
    `).all(req.user.id);
    res.json(groups);
  });

  app.get("/api/user/summary", authenticate, (req: any, res) => {
    const totalGroups = db.prepare("SELECT COUNT(*) as count FROM thanh_vien_day_von WHERE user_id = ?").get(req.user.id) as any;
    const totalBalance = db.prepare("SELECT SUM(total_received) as sum FROM thanh_vien_day_von WHERE user_id = ? AND received_date IS NOT NULL").get(req.user.id) as any;
    const activeGroups = db.prepare(`
      SELECT COUNT(*) as count 
      FROM day_von d
      JOIN thanh_vien_day_von tv ON d.id = tv.day_von_id
      WHERE tv.user_id = ? AND tv.received_date IS NULL
    `).get(req.user.id) as any;

    res.json({
      total_groups: totalGroups.count,
      total_balance: totalBalance.sum || 0,
      active_groups: activeGroups.count
    });
  });

  app.get("/api/groups/:id/stats", authenticate, (req: any, res) => {
    const group = db.prepare("SELECT * FROM day_von WHERE id = ?").get(req.params.id) as any;
    const myMembership = db.prepare("SELECT * FROM thanh_vien_day_von WHERE day_von_id = ? AND user_id = ?").get(req.params.id, req.user.id) as any;

    // Calculate total paid (simplified: count months passed since start)
    const startDate = new Date(group.start_date + "-01");
    const now = new Date();
    const monthsPassed = (now.getFullYear() - startDate.getFullYear()) * 12 + (now.getMonth() - startDate.getMonth()) + 1;

    const totalPaid = monthsPassed * group.monthly_amount; // This is a simplification, real logic would check dong_tien table
    const monthsRemaining = group.member_count - monthsPassed;

    res.json({ totalPaid, monthsRemaining });
  });

  // --- VITE SETUP ---

  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "custom",
    });
    app.use(vite.middlewares);

    app.get("/", async (req, res) => {
      const html = await vite.transformIndexHtml(req.url, await (await import("fs")).promises.readFile("index.html", "utf-8"));
      res.send(html);
    });
    app.get("/login", async (req, res) => {
      const html = await vite.transformIndexHtml(req.url, await (await import("fs")).promises.readFile("login.html", "utf-8"));
      res.send(html);
    });
    app.get("/admin", async (req, res) => {
      const html = await vite.transformIndexHtml(req.url, await (await import("fs")).promises.readFile("admin.html", "utf-8"));
      res.send(html);
    });
    app.get("/group/:id", async (req, res) => {
      const html = await vite.transformIndexHtml(req.url, await (await import("fs")).promises.readFile("group.html", "utf-8"));
      res.send(html);
    });
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("/", (req, res) => res.sendFile(path.join(distPath, "index.html")));
    app.get("/login", (req, res) => res.sendFile(path.join(distPath, "login.html")));
    app.get("/admin", (req, res) => res.sendFile(path.join(distPath, "admin.html")));
    app.get("/group/:id", (req, res) => res.sendFile(path.join(distPath, "group.html")));
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
