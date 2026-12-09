# Meet my data

Diseña la arquitectura visual de tu dashboard HTML y entrégasela a tu IA favorita para que lo construya.

**Úsala en el navegador:** https://filomenaantonellacocacola-hue.github.io/MeetMyData/

## Qué hace
- Lienzo para armar el plano: figuras, texto, imágenes (logo), notas en cada elemento.
- 24 moldes de dashboard: KPI, 12 gráficas, tabla, filtros, pestañas, encabezado, menú lateral…
- Lápiz con trazo recto y redondeo automático de figuras; fusión de figuras (Ctrl+Shift+M).
- 28 estilos, de suaves a crudos, con vista previa al pasar el mouse; combina colores, tipografía, forma, gráficas y espaciado de estilos distintos.
- **Páginas (subpestañas)** por dashboard, con pestañas o menú lateral enlazados a las páginas.
- **Varios proyectos abiertos en pestañas** y panel **Mis proyectos**; al volver, tus pestañas se restauran.
- **Mis estilos:** importa, exporta y combina estilos propios (`.mmstyle`).
- **Datos:** describe tus fuentes (columnas, tipo, formato) y qué muestra cada gráfica; los moldes dibujan valores de ejemplo con su formato.
- Paneles laterales ocultables (Ctrl+B / Ctrl+Alt+B).
- Exporta el **plano para IA** (`.md` + una imagen por página + logos), una imagen PNG, la guía de un estilo (`.md` + `.css`) o el catálogo de estilos.
- Español e inglés.

## Skill para Claude Code y Codex
Una skill con servidor MCP (`mcp/`) que lee tus datos (Excel, CSV, JSON), los analiza y genera **dos archivos**: el `.mmd` para editar el diseño aquí (con **datos falsos** del mismo formato) y un `.html` terminado con tus **datos reales**, que se abre sin internet. También crea estilos nuevos a partir de una captura. Funciona sin instalar la app: el `.mmd` se abre en esta web con **Archivo → Abrir**.

La app solo diseña: los datos y el backend los conectas tú después.

## Versión web vs. escritorio
- En la web, el plano para IA se descarga como un `.zip` (el `.md`, su imagen y la carpeta de imágenes). Descomprímelo y pásale el `.md` (y la imagen) a tu IA.
- "Nuevo" es **Alt+N** en el navegador (Ctrl+N lo reserva el navegador).
- Todo corre en tu navegador: tus planos no se suben a ningún servidor. Guarda tu proyecto (`.mmd`) para no perderlo.

## Desarrollo
```bash
npm install
npm run dev        # versión web en http://localhost:5173
npm test           # pruebas
npm run dist       # app de escritorio portable para Windows (../app/Meet my data.exe)
npm run mcp:build  # servidor MCP de la skill (mcp/dist/meet-my-data-mcp.mjs)
```
Pila: Electron + Vite + React + TypeScript + Konva + Zustand. Fuentes empaquetadas (licencia OFL).

## Licencia
© 2026 filomenaantonellacocacola-hue. Publicado bajo la [PolyForm Noncommercial License 1.0.0](LICENSE.md).

- **Permitido:** usar la app, estudiar el código y modificarlo para uso personal, educativo o de organizaciones sin fines de lucro.
- **No permitido sin permiso del autor:** cualquier uso comercial (venderla, incluirla en un producto o servicio de paga, usarla para fines de lucro).
- Para un permiso de uso comercial, abre un *issue* en este repositorio.

Las librerías y fuentes de terceros incluidas conservan sus propias licencias (MIT, ISC, BSD-3-Clause, Apache-2.0, OFL).

Hecho por **Anchor Devs**.
