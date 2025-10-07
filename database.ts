import Database from 'better-sqlite3';
import { Kysely, SqliteDialect, sql } from 'kysely';
import path from 'path';

export interface DatabaseSchema {
  teams: {
    id: number;
    name: string;
    league: string | null;
    country: string | null;
    logo_url: string | null;
    created_at: string;
    updated_at: string;
  };
  jerseys: {
    id: number;
    team_id: number;
    name: string;
    season: string;
    type: string;
    supplier: string | null;
    cost_price: number;
    retail_price: number;
    image_path: string | null;
    description: string | null;
    created_at: string;
    updated_at: string;
  };
  variants: {
    id: number;
    jersey_id: number;
    size: string;
    sleeve: string | null;
    sku: string;
    stock_quantity: number;
    low_stock_threshold: number;
    created_at: string;
    updated_at: string;
  };
  sales: {
    id: number;
    sku: string;
    quantity: number;
    sale_price: number;
    discount_amount: number;
    original_price: number;
    timestamp: string;
    customer_name: string | null;
    notes: string | null;
  };
  customers: {
    id: number;
    name: string;
    email: string | null;
    phone: string | null;
    address: string | null;
    created_at: string;
    updated_at: string;
  };
  stock_movements: {
    id: number;
    sku: string;
    movement_type: string;
    quantity: number;
    timestamp: string;
    notes: string | null;
    reference_id: number | null;
  };
  coupons: {
    id: number;
    code: string;
    is_used: number;
    used_at: string | null;
    created_at: string;
  };
}

const dataDirectory = process.env.DATA_DIRECTORY || './data';
const sqliteDb = new Database(path.join(dataDirectory, 'database.sqlite'));

export const db = new Kysely<DatabaseSchema>({
  dialect: new SqliteDialect({
    database: sqliteDb,
  }),
  log: ['query', 'error']
});

export { sql };
