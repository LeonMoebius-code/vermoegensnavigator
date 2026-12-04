import { modelCatalog } from "./model-catalog";
import catalog from "./data/product-catalog.json" with { type: "json" };

/** The dependency-closed product release is shared by A3 and future model consumers. */
export const publishedProductCatalog = modelCatalog(catalog);
