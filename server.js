// server.js
const express = require("express");
const path = require("path");
const bodyParser = require("body-parser");
const session = require("express-session");
const bcrypt = require("bcrypt");
const mysql = require("mysql");

const app = express();
const PORT = 3000;

// ===== DB Connection =====
const db = mysql.createConnection({
  host: "localhost",
  user: "root",
  password: "kali", // change if needed
  database: "parking-lot",
});

db.connect((err) => {
  if (err) throw err;
  console.log("✅ MySQL Connected...");
});

// ===== Middleware =====
app.use(bodyParser.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use(
  session({
    secret: "secretkey",
    resave: false,
    saveUninitialized: false,
  })
);
const adminEmail = [""]
const protectedRoutes = ["/dashboard", "/vehicles", "/slots", "/sessions", "/reservations", "/customers"];
const adminRoutes = ["/admin"];
app.use((req, res, next) => {
  if (protectedRoutes.includes(req.path)) {
    if (req.session && req.session.user) {

      res.locals.user = req.session.user;
      next();
    } else {
      res.redirect("/login?message=unauthorized");
    }
  } else {
    next();
  }
});

// ===== Routes =====

// Home
app.get("/", (req, res) => {
  res.render("index");
});

// Dashboard
// Dashboard
// Dashboard
app.get("/dashboard", (req, res) => {
  if (!req.session.user) return res.redirect("/login");

  const stats = {};

  // Total Customers
  db.query("SELECT COUNT(*) AS totalCustomers FROM Customer", (err, customers) => {
    if (err) throw err;
    stats.totalCustomers = customers[0].totalCustomers;

    // Total Vehicles
    db.query("SELECT COUNT(*) AS totalVehicles FROM Vehicle", (err2, vehicles) => {
      if (err2) throw err2;
      stats.totalVehicles = vehicles[0].totalVehicles;

      // Slots (available & occupied)
      db.query(
        "SELECT SUM(CASE WHEN is_occupied = FALSE THEN 1 ELSE 0 END) AS availableSlots, SUM(CASE WHEN is_occupied = TRUE THEN 1 ELSE 0 END) AS occupiedSlots FROM ParkingSlot",
        (err3, slotStats) => {
          if (err3) throw err3;
          stats.availableSlots = slotStats[0].availableSlots;
          stats.occupiedSlots = slotStats[0].occupiedSlots;

          // Active Sessions
          db.query(
            "SELECT COUNT(*) AS activeSessions FROM ParkingSession WHERE exit_time IS NULL",
            (err4, sessions) => {
              if (err4) throw err4;
              stats.activeSessions = sessions[0].activeSessions;

              // Today Revenue
              db.query(
                `SELECT IFNULL(SUM(total_fee), 0) AS todayRevenue
                 FROM ParkingSession
                 WHERE DATE(exit_time) = CURDATE()`,
                (err5, revenue) => {
                  if (err5) throw err5;
                  stats.todayRevenue = revenue[0].todayRevenue || 0;

                  // Recent Sessions (last 10)
                  db.query(
                    `SELECT s.session_id, s.entry_time, s.exit_time, IFNULL(s.total_fee,0) AS total_fee,
                            v.license_plate, ps.slot_number
                     FROM ParkingSession s
                     JOIN Vehicle v ON s.vehicle_id = v.vehicle_id
                     JOIN ParkingSlot ps ON s.slot_id = ps.slot_id
                     ORDER BY s.entry_time DESC
                     LIMIT 10`,
                    (err6, recentSessions) => {
                      if (err6) throw err6;

                      // Reservations (upcoming)
                      db.query(
                        `SELECT r.*, c.full_name AS customer_name, v.license_plate, ps.slot_number
                         FROM Reservation r
                         JOIN Customer c ON r.customer_id = c.customer_id
                         JOIN Vehicle v ON r.vehicle_id = v.vehicle_id
                         JOIN ParkingSlot ps ON r.slot_id = ps.slot_id
                         WHERE r.start_time >= NOW()
                         ORDER BY r.start_time ASC
                         LIMIT 10`,
                        (err7, reservations) => {
                          if (err7) throw err7;

                          // Monthly Passes (active)
                          db.query(
                            `SELECT m.*, c.full_name AS customer_name, v.license_plate
                             FROM MonthlyPass m
                             JOIN Customer c ON m.customer_id = c.customer_id
                             JOIN Vehicle v ON m.vehicle_id = v.vehicle_id
                             WHERE m.end_date >= CURDATE()
                             ORDER BY m.start_date DESC
                             LIMIT 10`,
                            (err8, monthlyPasses) => {
                              if (err8) throw err8;

                              res.render("dashboard", {
                                user: req.session.user,
                                stats,
                                recentSessions,
                                reservations,
                                monthlyPasses,
                              });
                            }
                          );
                        }
                      );
                    }
                  );
                }
              );
            }
          );
        }
      );
    });
  });
});


// Register
app.get("/register", (req, res) => {
  res.render("register");
});

app.post("/register", async (req, res) => {
  const { fullname, phone, email, password } = req.body;
  try {
    const hashed = await bcrypt.hash(password, 10);

    db.query(
      "INSERT INTO Customer (full_name, phone, email, password) VALUES (?, ?, ?, ?)",
      [fullname, phone, email, hashed],
      (err) => {
        if (err) {
          console.error(err);
          return res.send("Registration failed.");
        }
        res.redirect("/login");
      }
    );
  } catch (error) {
    console.error(error);
    res.send("Error during registration.");
  }
});

// Login
app.get("/login", (req, res) => {
  res.render("login");
});

app.post("/login", (req, res) => {
  const { email, password } = req.body;

  db.query("SELECT * FROM Customer WHERE email = ?", [email], async (err, results) => {
    if (err) {
      console.error(err);
      return res.send("Error occurred.");
    }
    if (results.length === 0) return res.send("User not found");

    const user = results[0];
    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.send("Invalid credentials");

    req.session.user = {
      id: user.customer_id,
      username: user.full_name,
      email: user.email,
    };
    res.redirect("/dashboard");
  });
});

// Logout
app.get("/logout", (req, res) => {
  req.session.destroy(() => {
    res.redirect("/");
  });
});

// ===== VEHICLES =====
app.get("/vehicles", (req, res) => {
  db.query("SELECT * FROM Vehicle", (err, rows) => {
    if (err) throw err;
    res.render("vehicles", { vehicles: rows });
  });
});

app.post("/vehicles/add", (req, res) => {
  const { license_plate, type, customer_id } = req.body;
  db.query(
    "INSERT INTO Vehicle (license_plate, type, customer_id) VALUES (?, ?, ?)",
    [license_plate, type, customer_id || null],
    (err) => {
      if (err) throw err;
      res.redirect("/vehicles");
    }
  );
});

app.post("/vehicles/delete/:id", (req, res) => {
  db.query("DELETE FROM Vehicle WHERE vehicle_id = ?", [req.params.id], (err) => {
    if (err) throw err;
    res.redirect("/vehicles");
  });
});

// ===== SLOTS =====
app.get("/slots", (req, res) => {
  db.query("SELECT * FROM ParkingSlot", (err, rows) => {
    if (err) throw err;
    res.render("slots", { slots: rows });
  });
});

app.post("/slots/add", (req, res) => {
  const { slot_number, slot_type } = req.body;
  db.query(
    "INSERT INTO ParkingSlot (slot_number, slot_type, is_occupied) VALUES (?, ?, false)",
    [slot_number, slot_type],
    (err) => {
      if (err) throw err;
      res.redirect("/slots");
    }
  );
});

app.post("/slots/delete/:id", (req, res) => {
  db.query("DELETE FROM ParkingSlot WHERE slot_id = ?", [req.params.id], (err) => {
    if (err) throw err;
    res.redirect("/slots");
  });
});

// ===== SESSIONS =====
app.get("/sessions", (req, res) => {
  db.query(
    `SELECT v.vehicle_id, v.license_plate, c.full_name AS customer_name
     FROM Vehicle v
     JOIN Customer c ON v.customer_id = c.customer_id`,
    (err, vehicles) => {
      if (err) throw err;

      db.query(
        "SELECT slot_id, slot_number FROM ParkingSlot WHERE is_occupied = FALSE",
        (err2, availableSlots) => {
          if (err2) throw err2;

          db.query(
            `SELECT s.session_id, s.entry_time, v.license_plate, ps.slot_number
             FROM ParkingSession s
             JOIN Vehicle v ON s.vehicle_id = v.vehicle_id
             JOIN ParkingSlot ps ON s.slot_id = ps.slot_id
             WHERE s.exit_time IS NULL`,
            (err3, activeSessions) => {
              if (err3) throw err3;

              db.query(
                `SELECT s.session_id, s.entry_time, s.exit_time, s.total_fee,
                        v.license_plate, ps.slot_number
                 FROM ParkingSession s
                 JOIN Vehicle v ON s.vehicle_id = v.vehicle_id
                 JOIN ParkingSlot ps ON s.slot_id = ps.slot_id
                 WHERE s.exit_time IS NOT NULL
                 ORDER BY s.exit_time DESC`,
                (err4, completedSessions) => {
                  if (err4) throw err4;

                  res.render("sessions", {
                    vehicles,
                    availableSlots,
                    activeSessions,
                    completedSessions,
                  });
                }
              );
            }
          );
        }
      );
    }
  );
});

// Start Session
app.post("/sessions/start", (req, res) => {
  const { vehicle_id, slot_id } = req.body;

  db.query(
    "INSERT INTO ParkingSession (vehicle_id, slot_id) VALUES (?, ?)",
    [vehicle_id, slot_id],
    (err) => {
      if (err) throw err;

      // Mark slot as occupied
      db.query("UPDATE ParkingSlot SET is_occupied = TRUE WHERE slot_id = ?", [slot_id], (err2) => {
        if (err2) throw err2;
        res.redirect("/sessions");
      });
    }
  );
});

// End Session
app.post("/sessions/end/:id", (req, res) => {
  const sessionId = req.params.id;

  db.query("SELECT slot_id, entry_time FROM ParkingSession WHERE session_id = ?", [sessionId], (err, results) => {
    if (err) throw err;
    if (results.length === 0) return res.redirect("/sessions");

    const { slot_id, entry_time } = results[0];
    const exitTime = new Date();
    const entryTime = new Date(entry_time);
    const hours = Math.ceil((exitTime - entryTime) / (1000 * 60 * 60));
    const fee = hours * 100; // Example: Ksh 100 per hour

    db.query(
      "UPDATE ParkingSession SET exit_time = NOW(), total_fee = ? WHERE session_id = ?",
      [fee, sessionId],
      (err2) => {
        if (err2) throw err2;

        db.query("UPDATE ParkingSlot SET is_occupied = FALSE WHERE slot_id = ?", [slot_id], (err3) => {
          if (err3) throw err3;
          res.redirect("/sessions");
        });
      }
    );
  });
});

// ===== RESERVATIONS =====

// View reservations
app.get("/reservations", (req, res) => {
  db.query(
    `SELECT r.*, c.full_name AS customer_name, v.license_plate, ps.slot_number
     FROM Reservation r
     JOIN Customer c ON r.customer_id = c.customer_id
     JOIN Vehicle v ON r.vehicle_id = v.vehicle_id
     JOIN ParkingSlot ps ON r.slot_id = ps.slot_id
     ORDER BY r.start_time DESC`,
    (err, reservations) => {
      if (err) throw err;

      // Fetch data for form dropdowns
      db.query("SELECT * FROM Customer", (err2, customers) => {
        if (err2) throw err2;

        db.query("SELECT * FROM Vehicle", (err3, vehicles) => {
          if (err3) throw err3;

          db.query(
            "SELECT * FROM ParkingSlot WHERE is_occupied = FALSE",
            (err4, slots) => {
              if (err4) throw err4;

              res.render("reservations", {
                reservations,
                customers,
                vehicles,
                slots,
              });
            }
          );
        });
      });
    }
  );
});

// Add reservation
app.post("/reservations/add", (req, res) => {
  const { customer_id, vehicle_id, slot_id, start_time, end_time } = req.body;

  db.query(
    `INSERT INTO Reservation (customer_id, vehicle_id, slot_id, start_time, end_time, status)
     VALUES (?, ?, ?, ?, ?, 'Upcoming')`,
    [customer_id, vehicle_id, slot_id, start_time, end_time],
    (err) => {
      if (err) {
        console.error("Error inserting reservation:", err);
        return res.send("Failed to add reservation.");
      }
      res.redirect("/reservations");
    }
  );
});

// Delete reservation
app.post("/reservations/delete/:id", (req, res) => {
  const reservationId = req.params.id;

  db.query("DELETE FROM Reservation WHERE reservation_id = ?", [reservationId], (err) => {
    if (err) {
      console.error("Error deleting reservation:", err);
      return res.send("Failed to delete reservation.");
    }
    res.redirect("/reservations");
  });
});


// ===== CUSTOMERS =====

// View all customers
app.get("/customers", (req, res) => {
  db.query("SELECT * FROM Customer", (err, rows) => {
    if (err) throw err;
    res.render("customers", { customers: rows });
  });
});

// Add customer
app.post("/customers/add", (req, res) => {
  const { full_name, phone, email, password } = req.body;
  const hashedPassword = bcrypt.hashSync(password, 10);

  db.query(
    "INSERT INTO Customer (full_name, phone, email, password) VALUES (?, ?, ?, ?)",
    [full_name, phone, email, hashedPassword],
    (err) => {
      if (err) throw err;
      res.redirect("/customers");
    }
  );
});

// Edit customer (GET form)
app.get("/customers/edit/:id", (req, res) => {
  db.query("SELECT * FROM Customer WHERE customer_id = ?", [req.params.id], (err, row) => {
    if (err) throw err;
    if (row.length === 0) return res.send("Customer not found");
    res.render("edit-customer", { customer: row[0] });
  });
});

// Update customer (POST)
app.post("/customers/edit/:id", (req, res) => {
  const { full_name, phone, email } = req.body;
  db.query(
    "UPDATE Customer SET full_name = ?, phone = ?, email = ? WHERE customer_id = ?",
    [full_name, phone, email, req.params.id],
    (err) => {
      if (err) throw err;
      res.redirect("/customers");
    }
  );
});

// Delete customer
app.post("/customers/delete/:id", (req, res) => {
  db.query("DELETE FROM Customer WHERE customer_id = ?", [req.params.id], (err) => {
    if (err) throw err;
    res.redirect("/customers");
  });
});



// ===== SERVER START =====
app.listen(PORT, () => {
  console.log(`🚀 Server running on http://localhost:${PORT}`);
});
