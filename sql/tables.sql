-- The 37 tables of the Kalyani software, as MySQL 8.0 shows them (version 53 of Start Kalyani).
-- Only the structure: no rows and no passwords.
--
-- This file is for reading. Start Kalyani makes the tables by itself, from backend/masters/models.py,
-- backend/accounts/models.py, backend/purchase/models.py, backend/store/models.py and backend/chat/models.py, so a change in this file changes nothing in the software.

create database if not exists kalyani_test character set utf8mb4;
use kalyani_test;

-- People who can log in. Only a hash of the password is kept, never the password
CREATE TABLE IF NOT EXISTS `users` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `user_name` varchar(150) NOT NULL,
  `password_hash` varchar(128) NOT NULL,
  `is_admin` tinyint(1) NOT NULL,
  `active` tinyint(1) NOT NULL,
  `last_login` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `user_name` (`user_name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- What each user may do on each sheet. No line means no right. The main admin (users.is_admin) needs no line
CREATE TABLE IF NOT EXISTS `user_rights` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `user_name` varchar(150) NOT NULL,
  `tab` varchar(60) NOT NULL,
  `sub_tab` varchar(60) NOT NULL,
  `sheet` varchar(60) NOT NULL,
  `page` varchar(80) NOT NULL,
  `can_view` tinyint(1) NOT NULL,
  `can_add` tinyint(1) NOT NULL,
  `can_update` tinyint(1) NOT NULL,
  `can_delete` tinyint(1) NOT NULL,
  `is_admin` tinyint(1) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `user_rights_once` (`user_name`,`page`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Item type: level 1 of raw material
CREATE TABLE IF NOT EXISTS `item_types` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `unit_conversion` varchar(10) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Category: level 2, under an item type
CREATE TABLE IF NOT EXISTS `categories` (
  `code` varchar(60) NOT NULL,
  `item_type` varchar(200) DEFAULT NULL,
  `name` varchar(200) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`),
  KEY `categories_item_type_919e5785` (`item_type`),
  CONSTRAINT `categories_item_type` FOREIGN KEY (`item_type`) REFERENCES `item_types` (`name`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Sub category: level 3, under a category
CREATE TABLE IF NOT EXISTS `sub_categories` (
  `code` varchar(60) NOT NULL,
  `category` varchar(200) NOT NULL,
  `name` varchar(100) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `sub_categories_once` (`name`,`category`),
  KEY `sub_categories_category_d64ed2bf` (`category`),
  CONSTRAINT `sub_categories_category` FOREIGN KEY (`category`) REFERENCES `categories` (`name`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Colour
CREATE TABLE IF NOT EXISTS `colours` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Unit
CREATE TABLE IF NOT EXISTS `units` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `measures_in` varchar(10) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Warehouse
CREATE TABLE IF NOT EXISTS `warehouses` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Bin, in a warehouse
CREATE TABLE IF NOT EXISTS `bins` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `warehouse` varchar(200) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `bins_once` (`name`,`warehouse`),
  KEY `bins_warehouse_b324ed2c` (`warehouse`),
  CONSTRAINT `bins_warehouse` FOREIGN KEY (`warehouse`) REFERENCES `warehouses` (`name`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Cutting table
CREATE TABLE IF NOT EXISTS `tables` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Cup
CREATE TABLE IF NOT EXISTS `cups` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Vendor
CREATE TABLE IF NOT EXISTS `vendors` (
  `vendor_id` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `work` varchar(20) NOT NULL,
  `phone` varchar(40) NOT NULL,
  `gmail` varchar(254) NOT NULL,
  `password_hash` varchar(128) NOT NULL,
  `password_sent_on` datetime(6) DEFAULT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  `coordinator_1_name` varchar(200) NOT NULL,
  `coordinator_1_mobile` varchar(10) NOT NULL,
  `coordinator_1_gmail` varchar(254) NOT NULL,
  `coordinator_1_designation` varchar(100) NOT NULL,
  `coordinator_1_date_of_birth` date DEFAULT NULL,
  `coordinator_2_name` varchar(200) NOT NULL,
  `coordinator_2_mobile` varchar(10) NOT NULL,
  `coordinator_2_gmail` varchar(254) NOT NULL,
  `coordinator_2_designation` varchar(100) NOT NULL,
  `coordinator_2_date_of_birth` date DEFAULT NULL,
  `coordinator_3_name` varchar(200) NOT NULL,
  `coordinator_3_mobile` varchar(10) NOT NULL,
  `coordinator_3_gmail` varchar(254) NOT NULL,
  `coordinator_3_designation` varchar(100) NOT NULL,
  `coordinator_3_date_of_birth` date DEFAULT NULL,
  `type_of_firm` varchar(20) NOT NULL,
  `gst_no` varchar(15) NOT NULL,
  `pan_no` varchar(10) NOT NULL,
  `msme_no` varchar(19) NOT NULL,
  `address` varchar(500) NOT NULL,
  `city` varchar(100) NOT NULL,
  `state` varchar(100) NOT NULL,
  `pin_code` varchar(6) NOT NULL,
  `account_holder_name` varchar(200) NOT NULL,
  `bank_name` varchar(100) NOT NULL,
  `account_no` varchar(18) NOT NULL,
  `ifsc_code` varchar(11) NOT NULL,
  `branch` varchar(100) NOT NULL,
  `account_type` varchar(10) NOT NULL,
  `owner_name` varchar(200) NOT NULL,
  `owner_organisation` varchar(200) NOT NULL,
  `owner_mobile` varchar(10) NOT NULL,
  `owner_gmail` varchar(254) NOT NULL,
  `owner_date_of_birth` date DEFAULT NULL,
  `owner_address` varchar(500) NOT NULL,
  `coordinator_1_password_hash` varchar(128) NOT NULL,
  `coordinator_2_password_hash` varchar(128) NOT NULL,
  `coordinator_3_password_hash` varchar(128) NOT NULL,
  `gst_certificate` varchar(200) NOT NULL,
  `owner_password_hash` varchar(128) NOT NULL,
  `msme_certificate` varchar(200) NOT NULL,
  `pan_card` varchar(200) NOT NULL,
  `photo` varchar(200) NOT NULL,
  `bank_document` varchar(200) NOT NULL,
  PRIMARY KEY (`vendor_id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Item (raw material)
CREATE TABLE IF NOT EXISTS `items` (
  `item_code` varchar(60) NOT NULL,
  `item_name` varchar(200) NOT NULL,
  `technical_name` varchar(200) NOT NULL,
  `ref_code` varchar(100) NOT NULL,
  `hsn_code` varchar(20) NOT NULL,
  `fabric_or_material` varchar(20) NOT NULL,
  `category` varchar(200) NOT NULL,
  `sub_category_1` varchar(100) NOT NULL,
  `sub_category_2` varchar(100) NOT NULL,
  `colour` varchar(200) DEFAULT NULL,
  `unit` varchar(200) NOT NULL,
  `purchase_unit` varchar(10) NOT NULL,
  `issue_unit` varchar(10) NOT NULL,
  `attribute_type` varchar(100) NOT NULL,
  `item_type` varchar(200) DEFAULT NULL,
  `gsm` varchar(40) NOT NULL,
  `width` varchar(40) NOT NULL,
  `m_issue_price` decimal(14,4) DEFAULT NULL,
  `gst_percent` decimal(14,4) DEFAULT NULL,
  `warehouse` varchar(200) DEFAULT NULL,
  `min_stock` decimal(14,4) DEFAULT NULL,
  `reorder_qty` decimal(14,4) DEFAULT NULL,
  `lifo_fifo` varchar(10) NOT NULL,
  `qc_required` varchar(10) NOT NULL,
  `status` varchar(10) NOT NULL,
  `remarks` varchar(1000) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`item_code`),
  UNIQUE KEY `items_once_in_colour` (`item_name`,`colour`),
  KEY `items_category_afc9965c` (`category`),
  KEY `items_colour_2c6e37f2` (`colour`),
  KEY `items_unit_9ae0b5b0` (`unit`),
  KEY `items_item_type_f2cbc259` (`item_type`),
  KEY `items_warehouse_0c3580f8` (`warehouse`),
  CONSTRAINT `items_category` FOREIGN KEY (`category`) REFERENCES `categories` (`name`) ON UPDATE CASCADE,
  CONSTRAINT `items_colour` FOREIGN KEY (`colour`) REFERENCES `colours` (`name`) ON UPDATE CASCADE,
  CONSTRAINT `items_item_type` FOREIGN KEY (`item_type`) REFERENCES `item_types` (`name`) ON UPDATE CASCADE,
  CONSTRAINT `items_unit` FOREIGN KEY (`unit`) REFERENCES `units` (`name`) ON UPDATE CASCADE,
  CONSTRAINT `items_warehouse` FOREIGN KEY (`warehouse`) REFERENCES `warehouses` (`name`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Article category (separate from the raw material category)
CREATE TABLE IF NOT EXISTS `article_categories` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Brand
CREATE TABLE IF NOT EXISTS `brands` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Article: one line for one size. All sizes of one article in one colour, cup and type have the same item_code
CREATE TABLE IF NOT EXISTS `articles` (
  `line_code` varchar(60) NOT NULL,
  `brand` varchar(200) DEFAULT NULL,
  `category` varchar(200) NOT NULL,
  `article_code` varchar(20) NOT NULL,
  `item_code` varchar(60) NOT NULL,
  `barcode` varchar(60) DEFAULT NULL,
  `article_name` varchar(200) NOT NULL,
  `cup` varchar(200) DEFAULT NULL,
  `colour` varchar(200) NOT NULL,
  `size` varchar(10) NOT NULL,
  `mrp` decimal(14,2) DEFAULT NULL,
  `wsp` decimal(14,2) DEFAULT NULL,
  `box_mrp` decimal(14,2) DEFAULT NULL,
  `packing_qty` decimal(14,0) DEFAULT NULL,
  `type` varchar(20) NOT NULL,
  `hsn_code` varchar(20) NOT NULL,
  `packing_type` varchar(100) NOT NULL,
  `status` varchar(10) NOT NULL,
  `remarks` varchar(1000) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`line_code`),
  UNIQUE KEY `barcode` (`barcode`),
  UNIQUE KEY `articles_once_in_size` (`article_name`,`colour`,`cup`,`type`,`size`),
  KEY `articles_category_b613b311` (`category`),
  KEY `articles_colour_455f58e1` (`colour`),
  KEY `articles_cup_457489cc` (`cup`),
  KEY `articles_item_code_fcead4c9` (`item_code`),
  KEY `articles_brand` (`brand`),
  KEY `articles_article_code_8ed44715` (`article_code`),
  CONSTRAINT `articles_brand` FOREIGN KEY (`brand`) REFERENCES `brands` (`name`) ON UPDATE CASCADE,
  CONSTRAINT `articles_category` FOREIGN KEY (`category`) REFERENCES `article_categories` (`name`) ON UPDATE CASCADE,
  CONSTRAINT `articles_colour` FOREIGN KEY (`colour`) REFERENCES `colours` (`name`) ON UPDATE CASCADE,
  CONSTRAINT `articles_cup` FOREIGN KEY (`cup`) REFERENCES `cups` (`name`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Purchase order: one line for one PO
CREATE TABLE IF NOT EXISTS `purchase_orders` (
  `order_no` varchar(20) NOT NULL,
  `order_date` date NOT NULL,
  `party_name` varchar(200) NOT NULL,
  `delivery_date` date DEFAULT NULL,
  `po_remarks` varchar(1000) NOT NULL,
  `terms_conditions` varchar(4000) NOT NULL,
  `total_qty` decimal(18,3) NOT NULL,
  `sub_total` decimal(18,2) NOT NULL,
  `gst_amt` decimal(18,2) NOT NULL,
  `freight` decimal(18,2) NOT NULL,
  `net_total` decimal(18,2) NOT NULL,
  `status` varchar(20) NOT NULL,
  `user_name` varchar(150) NOT NULL,
  `approved_by` varchar(150) NOT NULL,
  `approved_on` datetime(6) DEFAULT NULL,
  `vendor_status` varchar(20) NOT NULL,
  `vendor_note` varchar(500) NOT NULL,
  `vendor_status_on` datetime(6) DEFAULT NULL,
  `vendor_status_by` varchar(200) NOT NULL,
  `completed_on` datetime(6) DEFAULT NULL,
  `chat_delete_on` datetime(6) DEFAULT NULL,
  `open_issue` varchar(40) NOT NULL,
  `legal_hold` tinyint(1) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`order_no`),
  KEY `purchase_orders_party_name_3b2a39bb` (`party_name`),
  KEY `purchase_orders_chat_delete_on_1165e46c` (`chat_delete_on`),
  CONSTRAINT `purchase_orders_party_name` FOREIGN KEY (`party_name`) REFERENCES `vendors` (`name`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- The items of the POs: one line for one item on one PO
CREATE TABLE IF NOT EXISTS `purchase_order_items` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `order_no` varchar(20) NOT NULL,
  `line_no` int unsigned NOT NULL,
  `item_code` varchar(60) NOT NULL,
  `item_name` varchar(200) NOT NULL,
  `colour` varchar(200) NOT NULL,
  `technical_name` varchar(200) NOT NULL,
  `category` varchar(200) NOT NULL,
  `gsm` varchar(40) NOT NULL,
  `width` varchar(40) NOT NULL,
  `for_article` varchar(200) NOT NULL,
  `qty` decimal(18,3) NOT NULL,
  `unit` varchar(200) NOT NULL,
  `rate` decimal(18,4) NOT NULL,
  `gst_percent` decimal(18,4) NOT NULL,
  `amount` decimal(18,2) NOT NULL,
  `item_remarks` varchar(1000) NOT NULL,
  `vendor_dispatched_qty` decimal(18,3) NOT NULL,
  `delivery_date` date DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `purchase_order_items_once` (`order_no`,`line_no`),
  KEY `purchase_order_items_order_no_1eb131c4` (`order_no`),
  KEY `purchase_order_items_item_code_c1555631` (`item_code`),
  CONSTRAINT `purchase_order_items_item_code` FOREIGN KEY (`item_code`) REFERENCES `items` (`item_code`) ON UPDATE CASCADE,
  CONSTRAINT `purchase_order_items_order_no` FOREIGN KEY (`order_no`) REFERENCES `purchase_orders` (`order_no`) ON UPDATE CASCADE,
  CONSTRAINT `purchase_order_items_chk_1` CHECK ((`line_no` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- The price of one item from one vendor. price: accepted by the office. new_price: waits for an answer, or was refused
CREATE TABLE IF NOT EXISTS `vendor_prices` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `vendor_name` varchar(200) NOT NULL,
  `item_code` varchar(60) NOT NULL,
  `price` decimal(14,4) DEFAULT NULL,
  `new_price` decimal(14,4) DEFAULT NULL,
  `unit` varchar(200) NOT NULL,
  `status` varchar(20) NOT NULL,
  `reason` varchar(500) NOT NULL,
  `sent_by` varchar(200) NOT NULL,
  `sent_on` datetime(6) NOT NULL,
  `answered_by` varchar(150) NOT NULL,
  `answered_on` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `vendor_prices_once` (`vendor_name`,`item_code`),
  KEY `vendor_prices_vendor_name_7329b183` (`vendor_name`),
  KEY `vendor_prices_item_code_d320a6c7` (`item_code`),
  CONSTRAINT `vendor_prices_item_code` FOREIGN KEY (`item_code`) REFERENCES `items` (`item_code`) ON UPDATE CASCADE,
  CONSTRAINT `vendor_prices_vendor_name` FOREIGN KEY (`vendor_name`) REFERENCES `vendors` (`name`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Gate entry: one line for one delivery of a vendor for one PO
CREATE TABLE IF NOT EXISTS `gate_entries` (
  `gate_entry_no` varchar(20) NOT NULL,
  `gate_date` date NOT NULL,
  `order_no` varchar(20) NOT NULL,
  `vendor_name` varchar(200) NOT NULL,
  `vendor_challan_no` varchar(60) NOT NULL,
  `vendor_challan_date` date DEFAULT NULL,
  `vehicle_no` varchar(40) NOT NULL,
  `packages` varchar(40) NOT NULL,
  `remarks` varchar(1000) NOT NULL,
  `status` varchar(20) NOT NULL,
  `made_by` varchar(150) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`gate_entry_no`),
  KEY `gate_entries_order_no_42b2d8cd` (`order_no`),
  KEY `gate_entries_vendor_name_1753c8f3` (`vendor_name`),
  CONSTRAINT `gate_entries_order_no` FOREIGN KEY (`order_no`) REFERENCES `purchase_orders` (`order_no`) ON UPDATE CASCADE,
  CONSTRAINT `gate_entries_vendor_name` FOREIGN KEY (`vendor_name`) REFERENCES `vendors` (`name`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- The items on the challan of a gate entry
CREATE TABLE IF NOT EXISTS `gate_entry_items` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `gate_entry_no` varchar(20) NOT NULL,
  `order_line_no` int unsigned NOT NULL,
  `item_code` varchar(60) NOT NULL,
  `challan_qty` decimal(18,3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `gate_entry_items_once` (`gate_entry_no`,`order_line_no`),
  KEY `gate_entry_items_gate_entry_no_33810b88` (`gate_entry_no`),
  KEY `gate_entry_items_item_code_ee14ef01` (`item_code`),
  CONSTRAINT `gate_entry_items_gate_entry_no` FOREIGN KEY (`gate_entry_no`) REFERENCES `gate_entries` (`gate_entry_no`) ON UPDATE CASCADE,
  CONSTRAINT `gate_entry_items_item_code` FOREIGN KEY (`item_code`) REFERENCES `items` (`item_code`) ON UPDATE CASCADE,
  CONSTRAINT `gate_entry_items_chk_1` CHECK ((`order_line_no` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Material receipt (MR): what was really counted. A draft keeps its rolls in draft_rolls
CREATE TABLE IF NOT EXISTS `material_receipts` (
  `mr_no` varchar(20) NOT NULL,
  `mr_date` date NOT NULL,
  `gate_entry_no` varchar(20) NOT NULL,
  `order_no` varchar(20) NOT NULL,
  `vendor_name` varchar(200) NOT NULL,
  `remarks` varchar(1000) NOT NULL,
  `status` varchar(20) NOT NULL,
  `draft_rolls` json NOT NULL,
  `made_by` varchar(150) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`mr_no`),
  KEY `material_receipts_gate_entry_no_fbb61386` (`gate_entry_no`),
  KEY `material_receipts_order_no_7b332458` (`order_no`),
  KEY `material_receipts_vendor_name_09b66576` (`vendor_name`),
  CONSTRAINT `material_receipts_gate_entry_no` FOREIGN KEY (`gate_entry_no`) REFERENCES `gate_entries` (`gate_entry_no`) ON UPDATE CASCADE,
  CONSTRAINT `material_receipts_order_no` FOREIGN KEY (`order_no`) REFERENCES `purchase_orders` (`order_no`) ON UPDATE CASCADE,
  CONSTRAINT `material_receipts_vendor_name` FOREIGN KEY (`vendor_name`) REFERENCES `vendors` (`name`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Stock: one line for one roll or lot, with its barcode and where its quantity is now
CREATE TABLE IF NOT EXISTS `stock` (
  `stock_id` varchar(20) NOT NULL,
  `item_code` varchar(60) NOT NULL,
  `mr_no` varchar(20) NOT NULL,
  `order_no` varchar(20) NOT NULL,
  `order_line_no` int unsigned NOT NULL,
  `vendor_roll_no` varchar(60) NOT NULL,
  `warehouse` varchar(200) DEFAULT NULL,
  `bin_code` varchar(60) DEFAULT NULL,
  `received_qty` decimal(18,3) NOT NULL,
  `original_qty` decimal(18,3) DEFAULT NULL,
  `original_unit` varchar(200) NOT NULL,
  `gsm` decimal(18,3) DEFAULT NULL,
  `width_in` decimal(18,3) DEFAULT NULL,
  `measured_by` varchar(20) NOT NULL,
  `qc_pending_qty` decimal(18,3) NOT NULL,
  `available_qty` decimal(18,3) NOT NULL,
  `hold_qty` decimal(18,3) NOT NULL,
  `rejected_qty` decimal(18,3) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`stock_id`),
  KEY `stock_item_code_ce08e0f9` (`item_code`),
  KEY `stock_mr_no_a92f2a4d` (`mr_no`),
  KEY `stock_order_no_d73840b7` (`order_no`),
  KEY `stock_warehouse_2e01653b` (`warehouse`),
  KEY `stock_bin_code_ea14815d` (`bin_code`),
  CONSTRAINT `stock_bin_code` FOREIGN KEY (`bin_code`) REFERENCES `bins` (`code`) ON UPDATE CASCADE,
  CONSTRAINT `stock_item_code` FOREIGN KEY (`item_code`) REFERENCES `items` (`item_code`) ON UPDATE CASCADE,
  CONSTRAINT `stock_mr_no` FOREIGN KEY (`mr_no`) REFERENCES `material_receipts` (`mr_no`) ON UPDATE CASCADE,
  CONSTRAINT `stock_order_no` FOREIGN KEY (`order_no`) REFERENCES `purchase_orders` (`order_no`) ON UPDATE CASCADE,
  CONSTRAINT `stock_warehouse` FOREIGN KEY (`warehouse`) REFERENCES `warehouses` (`name`) ON UPDATE CASCADE,
  CONSTRAINT `stock_chk_1` CHECK ((`order_line_no` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Every movement of the stock. Nothing here is ever changed or deleted
CREATE TABLE IF NOT EXISTS `stock_ledger` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `moved_on` datetime(6) NOT NULL,
  `stock_id` varchar(20) NOT NULL,
  `item_code` varchar(60) NOT NULL,
  `stock_type` varchar(20) NOT NULL,
  `qty_in` decimal(18,3) NOT NULL,
  `qty_out` decimal(18,3) NOT NULL,
  `balance_qty` decimal(18,3) NOT NULL,
  `entered_qty` decimal(18,3) DEFAULT NULL,
  `entered_unit` varchar(200) NOT NULL,
  `gsm` decimal(18,3) DEFAULT NULL,
  `width_in` decimal(18,3) DEFAULT NULL,
  `movement` varchar(40) NOT NULL,
  `document_no` varchar(20) NOT NULL,
  `document_line` bigint unsigned NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `stock_ledger_once` (`document_no`,`document_line`,`stock_id`,`stock_type`,`movement`),
  KEY `stock_ledger_moved_on_a8524eda` (`moved_on`),
  KEY `stock_ledger_stock_id_a679adfb` (`stock_id`),
  KEY `stock_ledger_item_code_737194ec` (`item_code`),
  KEY `stock_ledger_document_no_1fb3f826` (`document_no`),
  CONSTRAINT `stock_ledger_item_code` FOREIGN KEY (`item_code`) REFERENCES `items` (`item_code`) ON UPDATE CASCADE,
  CONSTRAINT `stock_ledger_stock_id` FOREIGN KEY (`stock_id`) REFERENCES `stock` (`stock_id`) ON UPDATE CASCADE,
  CONSTRAINT `stock_ledger_chk_1` CHECK ((`document_line` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- QC: one line for one check of one roll. A hold gets a new line, to be checked again
CREATE TABLE IF NOT EXISTS `qc_checks` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `qc_no` varchar(20) NOT NULL,
  `source_no` varchar(20) NOT NULL,
  `stock_id` varchar(20) NOT NULL,
  `checked_from` varchar(20) NOT NULL,
  `check_no` int unsigned NOT NULL,
  `qty` decimal(18,3) NOT NULL,
  `accepted_qty` decimal(18,3) NOT NULL,
  `rejected_qty` decimal(18,3) NOT NULL,
  `hold_qty` decimal(18,3) NOT NULL,
  `unit` varchar(200) NOT NULL,
  `stock_qty` decimal(18,3) DEFAULT NULL,
  `actual_gsm` decimal(18,3) DEFAULT NULL,
  `actual_width_in` decimal(18,3) DEFAULT NULL,
  `reason` varchar(500) NOT NULL,
  `status` varchar(20) NOT NULL,
  `checked_by` varchar(150) NOT NULL,
  `checked_on` datetime(6) DEFAULT NULL,
  `approved_by` varchar(150) NOT NULL,
  `approved_on` datetime(6) DEFAULT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `qc_checks_qc_no_7732246f` (`qc_no`),
  KEY `qc_checks_source_no_2372b27f` (`source_no`),
  KEY `qc_checks_stock_id_a19d767a` (`stock_id`),
  CONSTRAINT `qc_checks_stock_id` FOREIGN KEY (`stock_id`) REFERENCES `stock` (`stock_id`) ON UPDATE CASCADE,
  CONSTRAINT `qc_checks_chk_1` CHECK ((`check_no` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Rejected material: debit note to the vendor, or kept at a new price
CREATE TABLE IF NOT EXISTS `supplier_returns` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `return_no` varchar(20) NOT NULL,
  `return_date` date NOT NULL,
  `type` varchar(20) NOT NULL,
  `vendor_name` varchar(200) NOT NULL,
  `order_no` varchar(20) NOT NULL,
  `stock_id` varchar(20) NOT NULL,
  `qty` decimal(18,3) NOT NULL,
  `entered_qty` decimal(18,3) DEFAULT NULL,
  `entered_unit` varchar(200) NOT NULL,
  `po_rate` decimal(18,4) NOT NULL,
  `rate` decimal(18,4) NOT NULL,
  `gst_percent` decimal(18,4) NOT NULL,
  `amount` decimal(18,2) NOT NULL,
  `remarks` varchar(1000) NOT NULL,
  `status` varchar(20) NOT NULL,
  `made_by` varchar(150) NOT NULL,
  `approved_by` varchar(150) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `supplier_returns_once` (`return_no`,`stock_id`),
  KEY `supplier_returns_return_no_bcf44fa1` (`return_no`),
  KEY `supplier_returns_vendor_name_4a06b99e` (`vendor_name`),
  KEY `supplier_returns_order_no_81a5d30d` (`order_no`),
  KEY `supplier_returns_stock_id_bab5b838` (`stock_id`),
  CONSTRAINT `supplier_returns_order_no` FOREIGN KEY (`order_no`) REFERENCES `purchase_orders` (`order_no`) ON UPDATE CASCADE,
  CONSTRAINT `supplier_returns_stock_id` FOREIGN KEY (`stock_id`) REFERENCES `stock` (`stock_id`) ON UPDATE CASCADE,
  CONSTRAINT `supplier_returns_vendor_name` FOREIGN KEY (`vendor_name`) REFERENCES `vendors` (`name`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Material issue to cutting or to a vendor
CREATE TABLE IF NOT EXISTS `material_issues` (
  `issue_no` varchar(20) NOT NULL,
  `issue_date` date NOT NULL,
  `issue_to` varchar(20) NOT NULL,
  `vendor_name` varchar(200) DEFAULT NULL,
  `for_article` varchar(200) NOT NULL,
  `reference_no` varchar(60) NOT NULL,
  `remarks` varchar(1000) NOT NULL,
  `status` varchar(20) NOT NULL,
  `made_by` varchar(150) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`issue_no`),
  KEY `material_issues_vendor_name_a5b4515e` (`vendor_name`),
  CONSTRAINT `material_issues_vendor_name` FOREIGN KEY (`vendor_name`) REFERENCES `vendors` (`name`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- The rolls of an issue
CREATE TABLE IF NOT EXISTS `material_issue_items` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `issue_no` varchar(20) NOT NULL,
  `stock_id` varchar(20) NOT NULL,
  `item_code` varchar(60) NOT NULL,
  `qty` decimal(18,3) NOT NULL,
  `entered_qty` decimal(18,3) DEFAULT NULL,
  `entered_unit` varchar(200) NOT NULL,
  `scanned_by` varchar(150) NOT NULL,
  `scanned_on` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `material_issue_items_once` (`issue_no`,`stock_id`),
  KEY `material_issue_items_issue_no_5a1b722f` (`issue_no`),
  KEY `material_issue_items_stock_id_de3c7b34` (`stock_id`),
  KEY `material_issue_items_item_code_dd1a94fa` (`item_code`),
  CONSTRAINT `material_issue_items_issue_no` FOREIGN KEY (`issue_no`) REFERENCES `material_issues` (`issue_no`) ON UPDATE CASCADE,
  CONSTRAINT `material_issue_items_item_code` FOREIGN KEY (`item_code`) REFERENCES `items` (`item_code`) ON UPDATE CASCADE,
  CONSTRAINT `material_issue_items_stock_id` FOREIGN KEY (`stock_id`) REFERENCES `stock` (`stock_id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Material that came back from cutting or a vendor
CREATE TABLE IF NOT EXISTS `production_returns` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `return_no` varchar(20) NOT NULL,
  `return_date` date NOT NULL,
  `issue_no` varchar(20) NOT NULL,
  `issue_item_id` bigint NOT NULL,
  `stock_id` varchar(20) NOT NULL,
  `qty` decimal(18,3) NOT NULL,
  `entered_qty` decimal(18,3) DEFAULT NULL,
  `entered_unit` varchar(200) NOT NULL,
  `qc_needed` tinyint(1) NOT NULL,
  `reason` varchar(500) NOT NULL,
  `status` varchar(20) NOT NULL,
  `made_by` varchar(150) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `production_returns_once` (`return_no`,`issue_item_id`),
  KEY `production_returns_return_no_04f3a5cb` (`return_no`),
  KEY `production_returns_issue_no_746c7579` (`issue_no`),
  KEY `production_returns_issue_item_id_445891ce` (`issue_item_id`),
  KEY `production_returns_stock_id_5ce89774` (`stock_id`),
  CONSTRAINT `production_returns_issue_item_id` FOREIGN KEY (`issue_item_id`) REFERENCES `material_issue_items` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `production_returns_issue_no` FOREIGN KEY (`issue_no`) REFERENCES `material_issues` (`issue_no`) ON UPDATE CASCADE,
  CONSTRAINT `production_returns_stock_id` FOREIGN KEY (`stock_id`) REFERENCES `stock` (`stock_id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Who did what with a document of the store, and when
CREATE TABLE IF NOT EXISTS `store_history` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `document_no` varchar(20) NOT NULL,
  `action` varchar(60) NOT NULL,
  `note` varchar(500) NOT NULL,
  `form_key` varchar(40) DEFAULT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `form_key` (`form_key`),
  KEY `store_history_document_no_8ecb86af` (`document_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- One line for each chat of a PO with its vendor. Private and PO team are from before version 42 and are not opened any more
CREATE TABLE IF NOT EXISTS `chats` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `kind` varchar(20) NOT NULL,
  `chat_key` varchar(340) NOT NULL,
  `order_no` varchar(20) DEFAULT NULL,
  `vendor_name` varchar(200) DEFAULT NULL,
  `last_message_id` bigint NOT NULL,
  `pinned_message_ids` varchar(200) NOT NULL,
  `made_on` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `chat_key` (`chat_key`),
  KEY `chats_order_no_3bef6ec2` (`order_no`),
  KEY `chats_vendor_name_50a47619` (`vendor_name`),
  CONSTRAINT `chats_order_no` FOREIGN KEY (`order_no`) REFERENCES `purchase_orders` (`order_no`) ON UPDATE CASCADE,
  CONSTRAINT `chats_vendor_name` FOREIGN KEY (`vendor_name`) REFERENCES `vendors` (`name`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Who gets the messages of a chat, and up to which one the person has read
CREATE TABLE IF NOT EXISTS `chat_members` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `chat_id` bigint NOT NULL,
  `person` varchar(220) NOT NULL,
  `last_read_message_id` bigint NOT NULL,
  `last_delivered_message_id` bigint NOT NULL,
  `unread_messages` int unsigned NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `chat_members_once` (`chat_id`,`person`),
  KEY `chat_members_person_61ec8db7` (`person`),
  CONSTRAINT `chat_members_chat_id` FOREIGN KEY (`chat_id`) REFERENCES `chats` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `chat_members_chk_1` CHECK ((`unread_messages` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- What is known about a file. The file itself is in the folder data/documents, once
CREATE TABLE IF NOT EXISTS `documents` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `file_name` varchar(200) NOT NULL,
  `document_type` varchar(40) NOT NULL,
  `file_type` varchar(10) NOT NULL,
  `file_size` bigint unsigned NOT NULL,
  `storage_name` varchar(64) NOT NULL,
  `shared_with_vendor` varchar(200) DEFAULT NULL,
  `status` varchar(20) NOT NULL,
  `virus_checked` tinyint(1) NOT NULL,
  `uploaded_by` varchar(220) NOT NULL,
  `uploaded_by_name` varchar(200) NOT NULL,
  `uploaded_on` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `documents_storage_name_0481b710` (`storage_name`),
  KEY `documents_shared_with_vendor_62cf9847` (`shared_with_vendor`),
  KEY `documents_status_0fffe9a5` (`status`),
  CONSTRAINT `documents_shared_with_vendor` FOREIGN KEY (`shared_with_vendor`) REFERENCES `vendors` (`name`) ON UPDATE CASCADE,
  CONSTRAINT `documents_chk_1` CHECK ((`file_size` >= 0))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Where a document belongs: a PO, a gate entry, an MR and so on
CREATE TABLE IF NOT EXISTS `document_links` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `document_id` bigint NOT NULL,
  `page` varchar(10) NOT NULL,
  `record_no` varchar(20) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `document_links_once` (`document_id`,`page`,`record_no`),
  KEY `document_links_record` (`page`,`record_no`),
  CONSTRAINT `document_links_document_id` FOREIGN KEY (`document_id`) REFERENCES `documents` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- The messages. Those of a completed PO are deleted after the days set by the admin, except kept decisions and business documents
CREATE TABLE IF NOT EXISTS `chat_messages` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `chat_id` bigint NOT NULL,
  `sender` varchar(220) NOT NULL,
  `kept_by` varchar(150) NOT NULL,
  `sender_name` varchar(200) NOT NULL,
  `message` longtext NOT NULL,
  `document_id` bigint DEFAULT NULL,
  `reply_to_message_id` bigint NOT NULL,
  `form_key` varchar(40) NOT NULL,
  `sent_on` datetime(6) NOT NULL,
  `forwarded` tinyint(1) NOT NULL,
  `reactions` longtext,
  `edited_on` datetime(6) DEFAULT NULL,
  `deleted_on` datetime(6) DEFAULT NULL,
  `first_message` longtext,
  PRIMARY KEY (`id`),
  UNIQUE KEY `chat_messages_once` (`chat_id`,`form_key`),
  KEY `chat_messages_document_id_85b514da` (`document_id`),
  KEY `chat_messages_order` (`chat_id`,`id`),
  CONSTRAINT `chat_messages_chat_id` FOREIGN KEY (`chat_id`) REFERENCES `chats` (`id`) ON UPDATE CASCADE,
  CONSTRAINT `chat_messages_document_id` FOREIGN KEY (`document_id`) REFERENCES `documents` (`id`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- When a person was last there, and the picture: one of each user, and one of each vendor (v: and the vendor code)
CREATE TABLE IF NOT EXISTS `chat_people` (
  `person` varchar(220) NOT NULL,
  `last_online` datetime(6) DEFAULT NULL,
  `picture` longblob,
  `picture_on` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`person`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- Completed, opened again, deleted, held: what happened to a chat or a document, and when
CREATE TABLE IF NOT EXISTS `chat_history` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `record_no` varchar(60) NOT NULL,
  `action` varchar(60) NOT NULL,
  `note` varchar(500) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`id`),
  KEY `chat_history_record_no_f824d4d2` (`record_no`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
