import { useSearchParams } from 'react-router';
import { CURRENT_PRODUCT_ID, PRODUCT_BY_ID, type Product } from '../../mocks';

/** Product of a product screen: `?product=<id>`, falling back to the current product (payments-platform). */
export function useProductParam(): { product: Product; setProductId: (id: string) => void } {
  const [search, setSearch] = useSearchParams();
  const id = search.get('product') ?? CURRENT_PRODUCT_ID;
  const product = PRODUCT_BY_ID.get(id) ?? PRODUCT_BY_ID.get(CURRENT_PRODUCT_ID)!;
  const setProductId = (next: string) => {
    const copy = new URLSearchParams(search);
    copy.set('product', next);
    setSearch(copy, { replace: true });
  };
  return { product, setProductId };
}
