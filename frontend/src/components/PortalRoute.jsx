import { Navigate } from 'react-router-dom';

const PortalRoute = ({ children }) => {
  const portalOk = sessionStorage.getItem('epharma_portal_ok') === 'true';
  if (!portalOk) {
    return <Navigate to="/" replace />;
  }
  return children;
};

export default PortalRoute;