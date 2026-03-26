# Custom Domain Setup

This project currently exposes itself to the internet through `localhost.run`, which returns a temporary `*.lhr.life` address. That address is not a real fixed domain, so it can change whenever the tunnel restarts.

If you already bought a domain, use one of the two stable setups below instead.

## Recommended: deploy to Vercel and bind your domain

This repository is a Next.js app and already uses a remote Postgres database, so Vercel is the simplest long-term setup.

### 1. Prepare the environment variables

Create real values for the variables shown in `.env.example`, especially:

- `DATABASE_URL`
- `NEXTAUTH_SECRET`
- `AUTH_SECRET`
- `AUTH_URL`
- `NEXTAUTH_URL`
- `AUTH_TRUST_HOST`
- `EMAIL_MODE`
- `QQ_EMAIL_USER`
- `QQ_EMAIL_PASS`
- `ZHIPU_API_KEY`

For a production domain such as `chat.example.com`, use:

```env
AUTH_URL="https://chat.example.com"
NEXTAUTH_URL="https://chat.example.com"
AUTH_TRUST_HOST=true
```

### 2. Deploy the project

1. Put this project in a Git repository and push it to GitHub, GitLab, or Bitbucket.
2. Import the repository into Vercel.
3. Add the environment variables in the Vercel project settings.
4. Run the first deployment.

### 3. Bind your purchased domain

1. In the Vercel project, open the Domains settings.
2. Add your domain, such as `chat.example.com`.
3. Follow the DNS record values shown by Vercel at that time.
4. Wait for the DNS status to become valid.

### 4. Verify the project after the domain switch

After the domain is live, confirm that these paths work with your real domain:

- `/`
- `/login`
- `/register`
- `/api/auth/*`
- `/api/send-verification`

If login or redirect behavior looks wrong, the first thing to re-check is whether `AUTH_URL` and `NEXTAUTH_URL` exactly match the final HTTPS domain.

## Alternative: keep the app on this Windows machine and use Cloudflare Tunnel

Choose this only if you want the site to keep running from your own computer instead of a cloud host.

### 1. Point the domain to Cloudflare

Move the domain's DNS management to Cloudflare, or add the domain zone to Cloudflare and manage DNS there.

### 2. Install and create a tunnel

Install `cloudflared`, then run:

```powershell
cloudflared tunnel login
cloudflared tunnel create chatbot-app
cloudflared tunnel route dns chatbot-app chat.example.com
```

### 3. Create the Cloudflare Tunnel config

Save a config file like this:

```yaml
tunnel: <tunnel-id>
credentials-file: C:\Users\<your-user>\.cloudflared\<tunnel-id>.json

ingress:
  - hostname: chat.example.com
    service: http://localhost:3000
  - service: http_status:404
```

### 4. Run the production server on this machine

In this project:

```powershell
npm run build
npm start
```

Then start the tunnel:

```powershell
cloudflared tunnel run chatbot-app
```

### 5. Update this project's local environment variables

In `.env.local`, set:

```env
AUTH_URL="https://chat.example.com"
NEXTAUTH_URL="https://chat.example.com"
AUTH_TRUST_HOST=true
```

Then restart the app.

### 6. Important tradeoffs

- Your computer must stay powered on and connected.
- If your local process stops, the site stops.
- This is more stable than `localhost.run`, but less reliable than deploying to Vercel or a VPS.

## Current launcher behavior

`start-share.bat` is still useful for temporary sharing, but it is not a formal custom-domain deployment method. It starts a production build locally and creates a temporary `localhost.run` tunnel, so its public URL can change.
