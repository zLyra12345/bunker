# Especificación de Seguridad Firestore — BunkoTaller

## 1. Invariantes de Datos
1. Todo documento en `/novels/{novelId}` pertenece exclusivamente a su `ownerId` (`request.auth.uid` con correo verificado).
2. Ningún personaje, ficha de mundo o capítulo puede existir sin un documento padre válido en `/novels/{novelId}` cuyo `ownerId` coincida con `request.auth.uid`.
3. Los identificadores de ruta (`novelId`, `characterId`, `worldId`, `chapterId`) deben cumplir `^[a-zA-Z0-9_\-]+$` y longitud máxima de 128 caracteres.
4. `ownerId`, `novelId` y `createdAt` son inmutables tras la creación.
5. `createdAt` y `updatedAt` deben coincidir estrictamente con `request.time`.
6. Ninguna consulta `list` delega el filtrado al cliente: las reglas exigen `resource.data.ownerId == request.auth.uid` y, en subcolecciones, verifican el dueño del documento padre.
7. Los campos tienen límites estrictos de longitud y rangos numéricos (`wordGoal` entre 1.000 y 300.000 en novelas; `100` a `20.000` en capítulos; `ability` máximo `400` caracteres; `chapterCount` máximo `250`). No se permiten campos sombra ni imágenes base64.

## 2. Payloads Adversarios ("Dirty Dozen")
1. **Identity Spoofing en Novel**: Crear `/novels/n1` con `ownerId: "otro_usuario"` -> **PERMISSION_DENIED**.
2. **Unverified Email**: Usuario autenticado con `email_verified: false` intentando crear o listar novelas -> **PERMISSION_DENIED**.
3. **Shadow Field Injection**: Crear novela con campo extra `{ isAdmin: true }` -> **PERMISSION_DENIED** por `keys().hasOnly(...)`.
4. **Update Shadow Field**: Actualizar novela añadiendo `{ isFeatured: true }` -> **PERMISSION_DENIED** por `affectedKeys().hasOnly(...)`.
5. **Immutable Owner Tampering**: Actualizar `ownerId` en novela o capítulo -> **PERMISSION_DENIED**.
6. **Immutable Timestamp Tampering**: Enviar `createdAt` distinto al existente o `updatedAt` distinto a `request.time` -> **PERMISSION_DENIED**.
7. **ID Poisoning**: Escribir en `/novels/invalid$id!with*badchars` o ID > 128 chars -> **PERMISSION_DENIED** por `isValidId()`.
8. **Orphan Subcollection Write**: Crear `/novels/inexistente/chapters/c1` sin padre existente -> **PERMISSION_DENIED** por `exists()` / `get()`.
9. **Cross-Tenant Subcollection Read/Write**: Usuario B intenta leer o escribir en `/novels/{novelDeA}/characters/ch1` -> **PERMISSION_DENIED** por Master Gate.
10. **Ability Limit Overflow**: Crear personaje con `ability` de 450 caracteres (> 400) -> **PERMISSION_DENIED**.
11. **Word Goal / Chapter Cap Overflow**: Crear novela con `wordGoal: 900000` (> 300000) o `chapterCount: 251` (> 250) -> **PERMISSION_DENIED**.
12. **Unscoped List Query**: Ejecutar `getDocs(collection(db, 'novels'))` sin `where('ownerId', '==', uid)` -> **PERMISSION_DENIED** por `allow list: if isSignedIn() && isVerified() && resource.data.ownerId == request.auth.uid`.
