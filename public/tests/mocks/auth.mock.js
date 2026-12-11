// Mock de core/auth.js para testes
let _role = 'admin';
export function setMockRole(r) { _role = r; }
export function isAdmin()  { return _role === 'admin'; }
export function isEditor() { return _role === 'editor'; }
export function isViewer() { return _role === 'viewer'; }
export default {};
