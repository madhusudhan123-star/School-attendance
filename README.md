# School Attendance ERP

## Run with Docker

You need Docker Desktop (or Docker Engine) with Docker Compose.

1. Download and extract this project, or clone the repository.
2. Open a terminal in the project folder containing `compose.yaml`.
3. Build and start the application:

   ```sh
   docker compose up --build
   ```

   The first run downloads the required images, builds the application, starts PostgreSQL, applies the database migration, and creates fictional demo accounts.
4. Open <http://localhost:8000> in your browser. The sign-in page is displayed.
5. To stop the application, press `Ctrl+C` in the terminal, or run:

   ```sh
   docker compose down
   ```

Docker Compose keeps database data in a volume, so it remains when you stop the containers. To remove the database and its data and create a fresh demo database next time, run:

```sh
docker compose down -v
```

## Sign in

There is **no registration or sign-up form**. Use one of the demo accounts created automatically when the app starts for the first time.

All demo accounts use this password:

```text
DemoSchool2026!
```

| School | Role | Email |
|---|---|---|
| Willowbrook Academy | Teacher, Year 7A | `teacher@willow.example` |
| Willowbrook Academy | Teacher, Year 7B | `teacher2@willow.example` |
| Willowbrook Academy | Principal | `principal@willow.example` |
| Cedar Grove School | Teacher, Year 7A | `teacher@cedar.example` |
| Cedar Grove School | Teacher, Year 7B | `teacher2@cedar.example` |
| Cedar Grove School | Principal | `principal@cedar.example` |

These are fictional accounts and data for demonstration.

## Technology

- Frontend: React 19, TypeScript, Vite, Tailwind CSS
- Backend: Node.js 22, Express 5, TypeScript
- Database: PostgreSQL 17
- ORM and migrations: Prisma 6
- Authentication: Express sessions, PostgreSQL session storage, Argon2id password hashing
- Containers: Docker and Docker Compose
