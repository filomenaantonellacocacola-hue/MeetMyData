# Meet my data

Diseña la arquitectura visual de tu dashboard HTML y entrégasela a tu IA favorita para que lo construya.

**Úsala en el navegador:** https://filomenaantonellacocacola-hue.github.io/MeetMyData/

## Qué hace
- Lienzo para armar el plano: figuras, texto, imágenes (logo), notas en cada elemento.
- 24 moldes de dashboard: KPI, 12 gráficas, tabla, filtros, pestañas, encabezado, menú lateral…
- Lápiz con trazo recto y redondeo automático de figuras; fusión de figuras (Ctrl+Shift+M).
- 28 estilos, de suaves a crudos, con vista previa al pasar el mouse; combina colores, tipografía, forma, gráficas y espaciado de estilos distintos.
- Exporta el **plano para IA** (`.md` + imagen + logos), una imagen PNG o la guía de un estilo (`.md` + `.css`).
- Español e inglés.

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
```
Pila: Electron + Vite + React + TypeScript + Konva + Zustand. Fuentes empaquetadas (licencia OFL).

## Licencia
© 2026 filomenaantonellacocacola-hue. Publicado bajo la [PolyForm Noncommercial License 1.0.0](LICENSE.md).

- **Permitido:** usar la app, estudiar el código y modificarlo para uso personal, educativo o de organizaciones sin fines de lucro.
- **No permitido sin permiso del autor:** cualquier uso comercial (venderla, incluirla en un producto o servicio de paga, usarla para fines de lucro).
- Para un permiso de uso comercial, abre un *issue* en este repositorio.

Las librerías y fuentes de terceros incluidas conservan sus propias licencias (MIT, ISC, Apache-2.0, OFL).
