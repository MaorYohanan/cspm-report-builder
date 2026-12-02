import { Navigate, useParams } from 'react-router';
import { hrefFor } from './hrefFor';

/** `/products/<id>` has no page of its own: it opens the versions tab. */
export function ProductIndexRedirect() {
  const { productId } = useParams();
  return <Navigate to={hrefFor('live', 'product-versions', { productId })} replace />;
}

/** Area landing addresses (`/governance`, `/admin`, `/library`) open the first screen of the area. */
export function ScreenRedirect({ screenId }: { screenId: string }) {
  return <Navigate to={hrefFor('live', screenId)} replace />;
}
