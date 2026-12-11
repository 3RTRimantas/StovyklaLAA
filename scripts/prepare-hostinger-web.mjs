import { writeFile } from 'node:fs/promises';

const config = `DirectoryIndex index.html
RewriteEngine On
RewriteCond %{REQUEST_FILENAME} !-f
RewriteCond %{REQUEST_FILENAME} !-d
RewriteCond %{REQUEST_URI} !^/(_expo|assets|\\.well-known)/
RewriteRule ^ index.html [L]

<IfModule mod_headers.c>
  Header always set Referrer-Policy "no-referrer"
  Header always set X-Content-Type-Options "nosniff"
  <Files "index.html">
    Header always set Cache-Control "no-cache"
  </Files>
</IfModule>
`;

await writeFile(new URL('../dist/.htaccess', import.meta.url), config);
