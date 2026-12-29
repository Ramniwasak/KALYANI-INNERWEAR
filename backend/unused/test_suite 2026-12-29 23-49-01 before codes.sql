-- Backup of the database test_suite
set names utf8mb4;
set foreign_key_checks = 0;

CREATE TABLE `article_categories` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
insert into `article_categories` values
('fgCategory1', 'fgCategory one', 'meena', '2026-12-29 23:49:01.689796'),
('fgCategory2', 'fgCategory two', 'meena', '2026-12-29 23:49:01.689796');

CREATE TABLE `articles` (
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
  KEY `articles_brand_63a0265d` (`brand`),
  KEY `articles_category_b613b311` (`category`),
  KEY `articles_article_code_8ed44715` (`article_code`),
  KEY `articles_item_code_fcead4c9` (`item_code`),
  KEY `articles_cup_457489cc` (`cup`),
  KEY `articles_colour_455f58e1` (`colour`),
  CONSTRAINT `articles_brand` FOREIGN KEY (`brand`) REFERENCES `brands` (`name`) ON UPDATE CASCADE,
  CONSTRAINT `articles_category` FOREIGN KEY (`category`) REFERENCES `article_categories` (`name`) ON UPDATE CASCADE,
  CONSTRAINT `articles_colour` FOREIGN KEY (`colour`) REFERENCES `colours` (`name`) ON UPDATE CASCADE,
  CONSTRAINT `articles_cup` FOREIGN KEY (`cup`) REFERENCES `cups` (`name`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
insert into `articles` values
('a1', NULL, 'fgCategory one', '1001', '1001-cup1-colour1', '1001-cup1-colour1', 'KRISTEN', 'cup one', 'colour one', '', NULL, NULL, NULL, NULL, 'Production', '6212', 'Box', 'Active', '', 'meena', '2026-12-29 23:49:01.691522'),
('article-0001', 'brand one', 'fgCategory two', '', 'A0001', '2900000000018', 'NOVA', 'B', 'Black', '32', NULL, NULL, NULL, NULL, 'Production', '', '', 'Active', '', 'meena', '2026-12-29 23:49:01.732985'),
('article-0002', 'brand one', 'fgCategory two', '', 'A0001', '2900000000019', 'SONA', 'B', 'Black', 'S', NULL, NULL, NULL, NULL, 'Production', '', '', 'Active', '', 'meena', '2026-12-29 23:49:01.732985');

CREATE TABLE `auth_group` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(150) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `auth_group_permissions` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `group_id` int NOT NULL,
  `permission_id` int NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `auth_group_permissions_group_id_permission_id_0cd325b0_uniq` (`group_id`,`permission_id`),
  KEY `auth_group_permissio_permission_id_84c5c92e_fk_auth_perm` (`permission_id`),
  CONSTRAINT `auth_group_permissio_permission_id_84c5c92e_fk_auth_perm` FOREIGN KEY (`permission_id`) REFERENCES `auth_permission` (`id`),
  CONSTRAINT `auth_group_permissions_group_id_b120cbf9_fk_auth_group_id` FOREIGN KEY (`group_id`) REFERENCES `auth_group` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `auth_permission` (
  `id` int NOT NULL AUTO_INCREMENT,
  `name` varchar(255) NOT NULL,
  `content_type_id` int NOT NULL,
  `codename` varchar(100) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `auth_permission_content_type_id_codename_01ab375a_uniq` (`content_type_id`,`codename`),
  CONSTRAINT `auth_permission_content_type_id_2f476e4b_fk_django_co` FOREIGN KEY (`content_type_id`) REFERENCES `django_content_type` (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=69 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
insert into `auth_permission` values
(1, 'Can add permission', 1, 'add_permission'),
(2, 'Can change permission', 1, 'change_permission'),
(3, 'Can delete permission', 1, 'delete_permission'),
(4, 'Can view permission', 1, 'view_permission'),
(5, 'Can add group', 2, 'add_group'),
(6, 'Can change group', 2, 'change_group'),
(7, 'Can delete group', 2, 'delete_group'),
(8, 'Can view group', 2, 'view_group'),
(9, 'Can add content type', 3, 'add_contenttype'),
(10, 'Can change content type', 3, 'change_contenttype'),
(11, 'Can delete content type', 3, 'delete_contenttype'),
(12, 'Can view content type', 3, 'view_contenttype'),
(13, 'Can add session', 4, 'add_session'),
(14, 'Can change session', 4, 'change_session'),
(15, 'Can delete session', 4, 'delete_session'),
(16, 'Can view session', 4, 'view_session'),
(17, 'Can add user', 5, 'add_user'),
(18, 'Can change user', 5, 'change_user'),
(19, 'Can delete user', 5, 'delete_user'),
(20, 'Can view user', 5, 'view_user'),
(21, 'Can add category', 6, 'add_category'),
(22, 'Can change category', 6, 'change_category'),
(23, 'Can delete category', 6, 'delete_category'),
(24, 'Can view category', 6, 'view_category'),
(25, 'Can add colour', 7, 'add_colour'),
(26, 'Can change colour', 7, 'change_colour'),
(27, 'Can delete colour', 7, 'delete_colour'),
(28, 'Can view colour', 7, 'view_colour'),
(29, 'Can add unit', 8, 'add_unit'),
(30, 'Can change unit', 8, 'change_unit'),
(31, 'Can delete unit', 8, 'delete_unit'),
(32, 'Can view unit', 8, 'view_unit'),
(33, 'Can add warehouse', 9, 'add_warehouse'),
(34, 'Can change warehouse', 9, 'change_warehouse'),
(35, 'Can delete warehouse', 9, 'delete_warehouse'),
(36, 'Can view warehouse', 9, 'view_warehouse'),
(37, 'Can add cutting table', 10, 'add_cuttingtable'),
(38, 'Can change cutting table', 10, 'change_cuttingtable'),
(39, 'Can delete cutting table', 10, 'delete_cuttingtable'),
(40, 'Can view cutting table', 10, 'view_cuttingtable'),
(41, 'Can add cup', 11, 'add_cup'),
(42, 'Can change cup', 11, 'change_cup'),
(43, 'Can delete cup', 11, 'delete_cup'),
(44, 'Can view cup', 11, 'view_cup'),
(45, 'Can add brand', 12, 'add_brand'),
(46, 'Can change brand', 12, 'change_brand'),
(47, 'Can delete brand', 12, 'delete_brand'),
(48, 'Can view brand', 12, 'view_brand'),
(49, 'Can add article category', 13, 'add_articlecategory'),
(50, 'Can change article category', 13, 'change_articlecategory'),
(51, 'Can delete article category', 13, 'delete_articlecategory'),
(52, 'Can view article category', 13, 'view_articlecategory'),
(53, 'Can add bin', 14, 'add_bin'),
(54, 'Can change bin', 14, 'change_bin'),
(55, 'Can delete bin', 14, 'delete_bin'),
(56, 'Can view bin', 14, 'view_bin'),
(57, 'Can add vendor', 15, 'add_vendor'),
(58, 'Can change vendor', 15, 'change_vendor'),
(59, 'Can delete vendor', 15, 'delete_vendor'),
(60, 'Can view vendor', 15, 'view_vendor'),
(61, 'Can add item', 16, 'add_item'),
(62, 'Can change item', 16, 'change_item'),
(63, 'Can delete item', 16, 'delete_item'),
(64, 'Can view item', 16, 'view_item'),
(65, 'Can add article', 17, 'add_article'),
(66, 'Can change article', 17, 'change_article'),
(67, 'Can delete article', 17, 'delete_article'),
(68, 'Can view article', 17, 'view_article');

CREATE TABLE `bins` (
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
insert into `bins` values
('bi1', 'F-01', 'warehouse one', 'meena', '2026-12-29 23:49:01.515388');

CREATE TABLE `brands` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
insert into `brands` values
('brand1', 'brand one', 'meena', '2026-12-29 23:49:01.687607'),
('brand2', 'brand two', 'meena', '2026-12-29 23:49:01.687607');

CREATE TABLE `categories` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
insert into `categories` values
('category1', 'category one', 'meena', '2026-12-29 23:49:01.504682'),
('category2', 'category two', 'meena', '2026-12-29 23:49:01.504682');

CREATE TABLE `colours` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
insert into `colours` values
('colour-0003', 'Black', 'meena', '2026-12-29 23:49:01.718348'),
('colour1', 'colour one', 'meena', '2026-12-29 23:49:01.507136'),
('colour2', 'colour two', 'meena', '2026-12-29 23:49:01.507136');

CREATE TABLE `cups` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
insert into `cups` values
('cup-0002', 'B', 'meena', '2026-12-29 23:49:01.725324'),
('cup1', 'cup one', 'meena', '2026-12-29 23:49:01.520556'),
('cup2', 'cup two', 'meena', '2026-12-29 23:49:01.520556');

CREATE TABLE `django_content_type` (
  `id` int NOT NULL AUTO_INCREMENT,
  `app_label` varchar(100) NOT NULL,
  `model` varchar(100) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `django_content_type_app_label_model_76bd3d3b_uniq` (`app_label`,`model`)
) ENGINE=InnoDB AUTO_INCREMENT=18 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
insert into `django_content_type` values
(5, 'accounts', 'user'),
(2, 'auth', 'group'),
(1, 'auth', 'permission'),
(3, 'contenttypes', 'contenttype'),
(17, 'masters', 'article'),
(13, 'masters', 'articlecategory'),
(14, 'masters', 'bin'),
(12, 'masters', 'brand'),
(6, 'masters', 'category'),
(7, 'masters', 'colour'),
(11, 'masters', 'cup'),
(10, 'masters', 'cuttingtable'),
(16, 'masters', 'item'),
(8, 'masters', 'unit'),
(15, 'masters', 'vendor'),
(9, 'masters', 'warehouse'),
(4, 'sessions', 'session');

CREATE TABLE `django_migrations` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `app` varchar(255) NOT NULL,
  `name` varchar(255) NOT NULL,
  `applied` datetime(6) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB AUTO_INCREMENT=16 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
insert into `django_migrations` values
(1, 'contenttypes', '0001_initial', '2026-12-29 23:48:59.291659'),
(2, 'contenttypes', '0002_remove_content_type_name', '2026-12-29 23:48:59.322528'),
(3, 'auth', '0001_initial', '2026-12-29 23:48:59.430918'),
(4, 'auth', '0002_alter_permission_name_max_length', '2026-12-29 23:48:59.459373'),
(5, 'auth', '0003_alter_user_email_max_length', '2026-12-29 23:48:59.463822'),
(6, 'auth', '0004_alter_user_username_opts', '2026-12-29 23:48:59.467167'),
(7, 'auth', '0005_alter_user_last_login_null', '2026-12-29 23:48:59.470460'),
(8, 'auth', '0006_require_contenttypes_0002', '2026-12-29 23:48:59.471864'),
(9, 'auth', '0007_alter_validators_add_error_messages', '2026-12-29 23:48:59.475614'),
(10, 'auth', '0008_alter_user_username_max_length', '2026-12-29 23:48:59.479999'),
(11, 'auth', '0009_alter_user_last_name_max_length', '2026-12-29 23:48:59.483491'),
(12, 'auth', '0010_alter_group_name_max_length', '2026-12-29 23:48:59.491969'),
(13, 'auth', '0011_update_proxy_permissions', '2026-12-29 23:48:59.501418'),
(14, 'auth', '0012_alter_user_first_name_max_length', '2026-12-29 23:48:59.505273'),
(15, 'sessions', '0001_initial', '2026-12-29 23:48:59.521368');

CREATE TABLE `django_session` (
  `session_key` varchar(40) NOT NULL,
  `session_data` longtext NOT NULL,
  `expire_date` datetime(6) NOT NULL,
  PRIMARY KEY (`session_key`),
  KEY `django_session_expire_date_a5c62663` (`expire_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE `items` (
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
  `item_type` varchar(100) NOT NULL,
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
  UNIQUE KEY `item_name` (`item_name`),
  KEY `items_category_afc9965c` (`category`),
  KEY `items_colour_2c6e37f2` (`colour`),
  KEY `items_unit_9ae0b5b0` (`unit`),
  KEY `items_warehouse_0c3580f8` (`warehouse`),
  CONSTRAINT `items_category` FOREIGN KEY (`category`) REFERENCES `categories` (`name`) ON UPDATE CASCADE,
  CONSTRAINT `items_colour` FOREIGN KEY (`colour`) REFERENCES `colours` (`name`) ON UPDATE CASCADE,
  CONSTRAINT `items_unit` FOREIGN KEY (`unit`) REFERENCES `units` (`name`) ON UPDATE CASCADE,
  CONSTRAINT `items_warehouse` FOREIGN KEY (`warehouse`) REFERENCES `warehouses` (`name`) ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
insert into `items` values
('i1', 'Cotton', '', '', '', 'Fabric', 'category one', '', '', 'colour two', 'unit one', '', '', '', '', NULL, NULL, NULL, NULL, NULL, '', '', 'Active', '', 'meena', '2026-12-29 23:49:01.680406'),
('i10', 'Hook', '', '', '', 'Material', 'category two', '', '', NULL, 'unit two', '', '', '', '', NULL, NULL, NULL, NULL, NULL, '', '', 'Active', '', 'meena', '2026-12-29 23:49:01.680406');

CREATE TABLE `tables` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
insert into `tables` values
('table1', 'table one', 'meena', '2026-12-29 23:49:01.518452'),
('table2', 'table two', 'meena', '2026-12-29 23:49:01.518452');

CREATE TABLE `units` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
insert into `units` values
('unit1', 'unit one', 'meena', '2026-12-29 23:49:01.510230'),
('unit2', 'unit two', 'meena', '2026-12-29 23:49:01.510230');

CREATE TABLE `users` (
  `id` bigint NOT NULL AUTO_INCREMENT,
  `user_name` varchar(150) NOT NULL,
  `password_hash` varchar(128) NOT NULL,
  `is_admin` tinyint(1) NOT NULL,
  `active` tinyint(1) NOT NULL,
  `last_login` datetime(6) DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `user_name` (`user_name`)
) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
insert into `users` values
(4, 'meena', 'pbkdf2_sha256$1000000$rJVP6SiLIVEodAaWXQUJhu$6eFn4NANxCo73Ij1YqR6i63ZqkrL7C8H/PcHA0MHPOU=', 0, 1, '2026-12-29 23:49:01.493384');

CREATE TABLE `vendors` (
  `vendor_id` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `work` varchar(20) NOT NULL,
  `phone` varchar(40) NOT NULL,
  `password_hash` varchar(128) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`vendor_id`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
insert into `vendors` values
('V006', 'Fabrics', 'Raw material', '', 'pbkdf2_sha256$1000000$5rssjMVoMAtd1PaV2Nket5$9gIgs/JtT05LXKR+4//7BJI7vCNHt6tXYl036I5WhiA=', 'meena', '2026-12-29 23:49:01.522237');

CREATE TABLE `warehouses` (
  `code` varchar(60) NOT NULL,
  `name` varchar(200) NOT NULL,
  `saved_by` varchar(150) NOT NULL,
  `saved_on` datetime(6) NOT NULL,
  PRIMARY KEY (`code`),
  UNIQUE KEY `name` (`name`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
insert into `warehouses` values
('warehouse1', 'warehouse one', 'meena', '2026-12-29 23:49:01.512885'),
('warehouse2', 'warehouse two', 'meena', '2026-12-29 23:49:01.512885');

set foreign_key_checks = 1;
-- End of the backup
