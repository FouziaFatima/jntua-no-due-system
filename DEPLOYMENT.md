# Deployment

This project is split for public hosting:

- Frontend: Vercel static site from `public/`
- Backend: Render Node service from `server.js`
- Database: MongoDB Atlas

## MongoDB Atlas

1. Create a MongoDB Atlas cluster.
2. Create a database user with a strong password.
3. Allow Render access in Network Access. For quick setup use `0.0.0.0/0`, then restrict it later if your plan supports fixed outbound IPs.
4. Copy the `mongodb+srv://...` connection string.

## Render Backend

Create a Render Web Service from this repository.

Use:

- Build command: `npm install`
- Start command: `npm start`
- Health check path: `/api/health`

Set environment variables from `.env.example`. Use long unique credentials for `ADMIN_PASSWORD`, `HOSTEL_PASSWORD`, and `COLLEGE_PASSWORD`.

After Render deploys, copy the public service URL, for example:

```text
https://jntua-no-due-api.onrender.com
```

## Vercel Frontend

Before deploying the frontend, set `API_BASE_URL` in `public/config.js` to the Render backend URL:

```js
window.JNTUA_CONFIG = {
  API_BASE_URL: "https://jntua-no-due-api.onrender.com"
};
```

Deploy the repository on Vercel. The included `vercel.json` serves the files in `public/` as the public website.

After Vercel deploys, set these Render environment variables to the Vercel URL:

```text
PUBLIC_APP_URL=https://your-vercel-site.vercel.app
ALLOWED_ORIGINS=https://your-vercel-site.vercel.app
```

Redeploy Render after changing those values.

## First Use

1. Open the Vercel site.
2. Log in to Admin with the secure credentials from Render environment variables.
3. Add real student records from Admin Dashboard.
4. Students can apply using their registration number.
5. Hostel and college offices approve or reject requests.
6. Approved certificates can be downloaded and verified publicly.
