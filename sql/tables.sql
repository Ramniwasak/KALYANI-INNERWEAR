-- The 19 tables of the Kalyani software, as MySQL 8.0 shows them (version 33 of Start Kalyani).
-- Only the structure: no rows and no passwords.
--
-- This file is for reading. Start Kalyani makes the tables by itself, from backend/masters/models.py,
-- backend/accounts/models.py and backend/purchase/models.py, so a change in this file changes nothing in the software.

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
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  `vendor_status_by` varchar(200) NOT NULL,
  PRIMARY KEY (`order_no`),
  KEY `purchase_orders_party_name_3b2a39bb` (`party_name`),
  CONSTRAINT `purchase_orders_party_name` FOREIGN KEY (`party_name`) REFERENCES `vendors` (`name`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
  CONSTRAINT `purchase_order_items_order_no` FOREIGN KEY (`order_no`) REFERENCES `purchase_orders` (`order_no`) ON UPDATE CASCADE,
  CONSTRAINT `purchase_order_items_chk_1` CHECK ((`line_no` >= 0))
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
