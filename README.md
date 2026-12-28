# Divyantar blog

The blog of divyantar.com with its own admin panel. It runs inside the main site's Express server.

| Address | What |
| --- | --- |
| `/blog/`, `/blog/hi/` | the blog, English and Hindi |
| `/blog/admin/` | write, publish and edit blogs. Opens with the team link, no accounts |
| `/blog/sitemap-index.xml` | list of pages for Google, always up to date |

## Join it to the main site

Works with an Express server on Node 22 or later, for example a full-stack app made in Google AI Studio. The blog is already built: the main project needs only `server.cjs`, `index.d.ts`, `package.json` and the folder `built/`.

1. Put this folder in the root of the main project as `blog/`. For Google AI Studio: add it to the app's GitHub repository, then pull the changes in AI Studio.
2. Run `npm install ./blog`. This adds `"divyantar-blog": "file:blog"` to `package.json`.
3. In the server file (`server.ts`), add this **above** `express.json()`, the Vite middleware and the catch-all route:

   ```ts
   import blog from 'divyantar-blog';
   app.use('/blog', blog);
   ```

   If the server is bundled with esbuild, keep `--packages=external`.
4. The blogs are saved in Firestore (Native mode). The server's service account needs the role "Cloud Datastore User" in the project that holds the database.
5. Set these on the server (AI Studio: Secrets. App Engine: `env_variables`):

   | Name | Value |
   | --- | --- |
   | `BLOG_KEY` | a long secret, 16 letters or more, only letters and numbers. Make one with `openssl rand -hex 16`. Never put it in the code. |
   | `BLOG_DATABASE` | only if the Firestore database is not `(default)`. AI Studio often makes one with another name: look for `firestoreDatabaseId` in the Firebase config file. |
   | `BLOG_PROJECT` | only if Firestore is in another Google Cloud project than the server |
   | `BLOG_STORE` | only if needed: `firestore` or `folder`. Cloud Run and App Engine use Firestore by themselves. Never use `folder` there: the blogs would be lost at the next restart. |

6. **Check the Firestore security rules.** Browsers must not read or write any collection whose name starts with `blog_`. A rule like `match /{document=**} { allow read, write: if true; }` would show unfinished blogs to anyone and let anyone change them. The server does not go through these rules, so blocking everything there is right.
7. Deploy. Open `/blog/`, then the team link: `https://divyantar.com/blog/admin/#` with the `BLOG_KEY` right after it. Write a test blog, publish it, deploy once more and see that it is still there. Send the link only to the people who write blogs.
8. Add a "Blog" link to `/blog/` in the main site's menu and footer, and add this line to its robots.txt. Submit the same address in Google Search Console:

       Sitemap: https://divyantar.com/blog/sitemap-index.xml

### Text for the AI in Google AI Studio

> The folder `blog/` holds a finished blog as an Express handler. Do not change, reformat or rebuild anything inside `blog/`. Add the dependency `"divyantar-blog": "file:blog"` to package.json. In the server file add `import blog from 'divyantar-blog'` and `app.use('/blog', blog)` above express.json(), the Vite middleware and the catch-all route. Keep `--packages=external` if the server is bundled. Add a "Blog" link to `/blog/` in the menu and the footer; it must be a normal link with a full page load, not a client-side route. Change nothing else.

## Try it alone, for example in Google AI Studio

`npm install`, then `npm run dev`: http://localhost:3000/blog/. For the panel, set `BLOG_KEY` and open `/blog/admin/#` with the key right after it, in a tab of its own (it does not open inside a preview frame). Blogs written here are only for trying it out and can disappear. `npm run build` and `npm start` run the finished version. The real blog belongs inside the main site, as described above.

## Good to know

- **Share**: next to each live blog in the panel. It gives the text for Substack, Quora and Reddit, ready to copy. People post it by hand, because these sites have no official way to post by program for this use.

- New and edited blogs are in Firestore (`blog_posts`), pictures too (`blog_media`). A deploy never touches them. The first 30 blogs are files in `src/content/posts`; editing one in the panel saves a copy in Firestore, which is then shown instead.
- A blog is on every server within 30 seconds. If Firestore cannot be reached, the site keeps showing what it had.
- A blog goes live in each language that is complete, so Hindi can follow later.
- The team link is needed once on each phone or laptop. After that `/blog/admin/` opens directly.
- **Anyone who has the team link can publish and delete.** If it gets out, or someone leaves the team, change `BLOG_KEY` and deploy: the old link and every browser stop at once. Send the new link to the team.

## Try it on your own computer

    npm install
    npm run build
    npm start     # shows the address of the blog and of the panel

Blogs are then saved in the folder `data/`. `npm run app` joins the first 30 blogs into one file, `app/index.html`, for a quick look.

## Change the code

Run `npm run build` after any change, and copy the new `built/` along.

- Colours and fonts: `src/styles/tokens.css`. Links and button text: `src/config.ts`.
- Categories: one line in `CATS` in `src/config.ts`, and its pictures in `SHARED` in `src/lib.ts`.
- Category texts for Google: `src/seo.ts`.
- Pictures that everyone can choose: put a 4:3 picture, 1600px wide or more, in `pictures/NAME.jpg`, run `npm run pictures`, and describe it under `ALT` in `src/seo.ts`.
- Admin panel: `src/admin/`, `src/pages/admin/` and `src/server/`.
