//add a row into table test of mysql database nodedb with express and bootstarp
function main() {
  let express = require("express");
  let app = express();
  let morgan = require("morgan");
  let db_con = require("./config/db.js");
  const cors = require("cors");
  const path = require("path");
  const mongoose = require("mongoose");

  let authRoutes = require("./routes/authRoutes.js");
  let unitRoutes = require("./routes/unitRoutes.js");
  let internalexternalRoutes = require("./routes/internalexternalRoutes.js");
  let academicRoutes = require("./routes/academicRoutes.js");

  db_con();

  let dotenv = require("dotenv");
  dotenv.config();

  let port = Number(process.env.PORT) || 3000;

  // Start server with retry if port is in use
  const maxPortRetries = 10;

  function startServer(attemptPort, attempt = 0) {
    const server = app.listen(attemptPort, function () {
      console.log(
        "Server is ready, please open your browser at http://localhost:%s",
        attemptPort,
      );
    });

    server.on("error", (err) => {
      if (err && err.code === "EADDRINUSE") {
        if (attempt < maxPortRetries) {
          const nextPort = attemptPort + 1;
          console.warn(`Port ${attemptPort} in use, trying ${nextPort}...`);
          // attempt again after a short delay
          setTimeout(() => startServer(nextPort, attempt + 1), 200);
        } else {
          console.error(
            `Could not bind server after ${maxPortRetries} attempts. Exiting.`,
          );
          process.exit(1);
        }
      } else {
        console.error("Server error:", err);
        process.exit(1);
      }
    });
  }

  app.use(
    cors({
      origin: "*",
      methods: ["GET", "POST", "PUT", "DELETE"],
      credentials: true,
    }),
  );

  app.use(express.json());
  app.use(morgan("dev"));

  app.use((req, res, next) => {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization",
    );
    next();
  });

  app.get("/", (req, res) => res.send(`Welcome to TT`));

  app.use("/auth", authRoutes);
  app.use("/ut", unitRoutes);
  app.use("/ie", internalexternalRoutes);
  app.use("/ac", academicRoutes);

  app.get("*", (req, res) => res.send("Erorr : 404"));

  startServer(port);
}

main();
