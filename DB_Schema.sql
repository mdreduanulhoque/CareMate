-- ============================================================================
-- CareBridge (CareMate) — Complete MySQL 8.0 / MariaDB 10.4+ Database Schema
-- ============================================================================
-- Source of Truth: backend/src/main/resources/db/migration/V1..V6
-- Keep this file in sync whenever a new Flyway migration modifies the schema.
-- Note: In runtime environments, Flyway manages schema migrations automatically
--       (`spring.jpa.hibernate.ddl-auto=validate`). If you import this file
--       manually into an empty database, do not run Flyway against the same
--       schema without baselining first.
-- ============================================================================

CREATE DATABASE IF NOT EXISTS carebridge
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE carebridge;

-- ----------------------------------------------------------------------------
-- V1: Users
-- ----------------------------------------------------------------------------
CREATE TABLE users (
    id BIGINT NOT NULL AUTO_INCREMENT,
    full_name VARCHAR(120) NOT NULL,
    mobile_number VARCHAR(20) NOT NULL,
    email VARCHAR(160) NULL,
    password_hash VARCHAR(100) NOT NULL,
    address VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT pk_users PRIMARY KEY (id),
    CONSTRAINT uq_users_mobile_number UNIQUE (mobile_number),
    CONSTRAINT chk_users_role CHECK (role IN ('CUSTOMER', 'CARETAKER', 'ADMIN'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_users_role_active ON users (role, is_active);

-- ----------------------------------------------------------------------------
-- V2: Caretaker Verification Applications, Profiles, and Certifications
-- ----------------------------------------------------------------------------
CREATE TABLE caretaker_applications (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    application_number INT NOT NULL,
    dob DATE NOT NULL,
    qualification VARCHAR(255) NOT NULL,
    experience VARCHAR(1500) NULL,
    documents_drive_link VARCHAR(1000) NOT NULL,
    drive_link_reachable BOOLEAN NULL,
    drive_check_note VARCHAR(255) NULL,
    status VARCHAR(20) NOT NULL,
    rejection_reason VARCHAR(1000) NULL,
    reviewed_by_admin_id BIGINT NULL,
    submitted_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    reviewed_at TIMESTAMP(6) NULL,
    CONSTRAINT pk_caretaker_applications PRIMARY KEY (id),
    CONSTRAINT fk_caretaker_apps_user FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT fk_caretaker_apps_admin FOREIGN KEY (reviewed_by_admin_id) REFERENCES users (id),
    CONSTRAINT uq_caretaker_apps_user_number UNIQUE (user_id, application_number),
    CONSTRAINT chk_caretaker_apps_status CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_caretaker_apps_status_submitted ON caretaker_applications (status, submitted_at);
CREATE INDEX idx_caretaker_apps_user_number ON caretaker_applications (user_id, application_number);

CREATE TABLE caretaker_profiles (
    id BIGINT NOT NULL AUTO_INCREMENT,
    user_id BIGINT NOT NULL,
    primary_qualification VARCHAR(255) NOT NULL,
    location_area VARCHAR(160) NOT NULL,
    profile_image_url VARCHAR(500) NULL,
    bio VARCHAR(2000) NULL,
    rate_amount DECIMAL(10, 2) NULL,
    rate_type VARCHAR(20) NOT NULL DEFAULT 'DAILY',
    is_available BOOLEAN NOT NULL DEFAULT TRUE,
    avg_rating DECIMAL(3, 2) NOT NULL DEFAULT 0.00,
    completed_hires_count INT NOT NULL DEFAULT 0,
    hire_again_percentage DECIMAL(5, 2) NOT NULL DEFAULT 0.00,
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT pk_caretaker_profiles PRIMARY KEY (id),
    CONSTRAINT fk_caretaker_profiles_user FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT uq_caretaker_profiles_user UNIQUE (user_id),
    CONSTRAINT chk_caretaker_profiles_rate_type CHECK (rate_type IN ('HOURLY', 'DAILY'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_caretaker_profiles_feed ON caretaker_profiles (is_available, rate_type, rate_amount);

CREATE TABLE caretaker_certifications (
    id BIGINT NOT NULL AUTO_INCREMENT,
    caretaker_profile_id BIGINT NOT NULL,
    title VARCHAR(180) NOT NULL,
    issuing_organization VARCHAR(180) NOT NULL,
    document_drive_link VARCHAR(1000) NOT NULL,
    drive_link_reachable BOOLEAN NULL,
    drive_check_note VARCHAR(255) NULL,
    verification_status VARCHAR(20) NOT NULL,
    rejection_reason VARCHAR(1000) NULL,
    reviewed_by_admin_id BIGINT NULL,
    submitted_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    reviewed_at TIMESTAMP(6) NULL,
    CONSTRAINT pk_caretaker_certifications PRIMARY KEY (id),
    CONSTRAINT fk_caretaker_certs_profile FOREIGN KEY (caretaker_profile_id) REFERENCES caretaker_profiles (id),
    CONSTRAINT fk_caretaker_certs_admin FOREIGN KEY (reviewed_by_admin_id) REFERENCES users (id),
    CONSTRAINT chk_caretaker_certs_status CHECK (verification_status IN ('PENDING', 'APPROVED', 'REJECTED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_caretaker_certs_status_submitted ON caretaker_certifications (verification_status, submitted_at);
CREATE INDEX idx_caretaker_certs_profile_status ON caretaker_certifications (caretaker_profile_id, verification_status);

-- ----------------------------------------------------------------------------
-- V3: Contact Unlocks & Chat Messages (Negotiation + Dispute)
-- ----------------------------------------------------------------------------
CREATE TABLE contact_unlocks (
    id BIGINT NOT NULL AUTO_INCREMENT,
    customer_id BIGINT NOT NULL,
    caretaker_id BIGINT NOT NULL,
    unlocked_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT pk_contact_unlocks PRIMARY KEY (id),
    CONSTRAINT fk_contact_unlocks_customer FOREIGN KEY (customer_id) REFERENCES users (id),
    CONSTRAINT fk_contact_unlocks_caretaker FOREIGN KEY (caretaker_id) REFERENCES users (id),
    CONSTRAINT uq_contact_unlocks_pair UNIQUE (customer_id, caretaker_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_contact_unlocks_customer ON contact_unlocks (customer_id, unlocked_at);
CREATE INDEX idx_contact_unlocks_caretaker ON contact_unlocks (caretaker_id, unlocked_at);

CREATE TABLE chat_messages (
    id BIGINT NOT NULL AUTO_INCREMENT,
    room_id VARCHAR(120) NOT NULL,
    room_type VARCHAR(20) NOT NULL,
    sender_id BIGINT NOT NULL,
    contract_id BIGINT NULL,
    content VARCHAR(2000) NOT NULL,
    sent_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT pk_chat_messages PRIMARY KEY (id),
    CONSTRAINT fk_chat_messages_sender FOREIGN KEY (sender_id) REFERENCES users (id),
    CONSTRAINT chk_chat_messages_room_type CHECK (room_type IN ('NEGOTIATION', 'DISPUTE'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_chat_messages_room_sent ON chat_messages (room_id, sent_at, id);
CREATE INDEX idx_chat_messages_sender ON chat_messages (sender_id);

-- ----------------------------------------------------------------------------
-- V4: Hire Contracts
-- ----------------------------------------------------------------------------
CREATE TABLE hire_contracts (
    id BIGINT NOT NULL AUTO_INCREMENT,
    customer_id BIGINT NOT NULL,
    caretaker_id BIGINT NOT NULL,
    agreed_rate DECIMAL(10, 2) NOT NULL,
    rate_type VARCHAR(20) NOT NULL,
    scheduled_start_time TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    scheduled_end_time TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    actual_end_time TIMESTAMP(6) NULL,
    cancellation_or_early_end_reason VARCHAR(1000) NULL,
    initiated_by_id BIGINT NULL,
    notes VARCHAR(1000) NULL,
    status VARCHAR(40) NOT NULL,
    customer_payment_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
    caretaker_payment_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
    payment_reference_note VARCHAR(500) NULL,
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT pk_hire_contracts PRIMARY KEY (id),
    CONSTRAINT fk_hire_contracts_customer FOREIGN KEY (customer_id) REFERENCES users (id),
    CONSTRAINT fk_hire_contracts_caretaker FOREIGN KEY (caretaker_id) REFERENCES users (id),
    CONSTRAINT fk_hire_contracts_initiated_by FOREIGN KEY (initiated_by_id) REFERENCES users (id),
    CONSTRAINT chk_hire_contracts_rate_type CHECK (rate_type IN ('HOURLY', 'DAILY', 'FIXED')),
    CONSTRAINT chk_hire_contracts_status CHECK (status IN (
        'REQUESTED',
        'SCHEDULED',
        'ACTIVE',
        'DECLINED',
        'CANCELLED',
        'COMPLETED_PENDING_SETTLEMENT',
        'CLOSED_PAID',
        'PAYMENT_DISPUTED',
        'DISPUTE_RESOLVED'
    ))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_hire_contracts_caretaker_status_time
    ON hire_contracts (caretaker_id, status, scheduled_start_time, scheduled_end_time);
CREATE INDEX idx_hire_contracts_customer_created
    ON hire_contracts (customer_id, created_at);
CREATE INDEX idx_hire_contracts_caretaker_created
    ON hire_contracts (caretaker_id, created_at);
CREATE INDEX idx_hire_contracts_status_end
    ON hire_contracts (status, scheduled_end_time);

-- ----------------------------------------------------------------------------
-- V5: Two-Way Reviews
-- ----------------------------------------------------------------------------
CREATE TABLE reviews (
    id BIGINT NOT NULL AUTO_INCREMENT,
    contract_id BIGINT NOT NULL,
    reviewer_id BIGINT NOT NULL,
    reviewee_id BIGINT NOT NULL,
    reviewer_role VARCHAR(20) NOT NULL,
    rating INT NULL,
    comment VARCHAR(2000) NULL,
    would_engage_again BOOLEAN NULL,
    is_submitted BOOLEAN NOT NULL DEFAULT FALSE,
    is_edited BOOLEAN NOT NULL DEFAULT FALSE,
    is_locked BOOLEAN NOT NULL DEFAULT FALSE,
    submitted_at TIMESTAMP(6) NULL DEFAULT NULL,
    updated_at TIMESTAMP(6) NULL DEFAULT NULL,
    editable_until TIMESTAMP(6) NULL DEFAULT NULL,
    created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    CONSTRAINT pk_reviews PRIMARY KEY (id),
    CONSTRAINT fk_reviews_contract FOREIGN KEY (contract_id) REFERENCES hire_contracts (id),
    CONSTRAINT fk_reviews_reviewer FOREIGN KEY (reviewer_id) REFERENCES users (id),
    CONSTRAINT fk_reviews_reviewee FOREIGN KEY (reviewee_id) REFERENCES users (id),
    CONSTRAINT uq_reviews_contract_reviewer UNIQUE (contract_id, reviewer_id),
    CONSTRAINT chk_reviews_reviewer_role CHECK (reviewer_role IN ('CUSTOMER', 'CARETAKER')),
    CONSTRAINT chk_reviews_rating CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_reviews_reviewer_submitted
    ON reviews (reviewer_id, is_submitted, created_at);
CREATE INDEX idx_reviews_reviewee_submitted
    ON reviews (reviewee_id, is_submitted, submitted_at);
CREATE INDEX idx_reviews_lock_maintenance
    ON reviews (is_submitted, is_locked, editable_until);

-- ----------------------------------------------------------------------------
-- V6: Payment Disputes
-- ----------------------------------------------------------------------------
CREATE TABLE payment_disputes (
    id BIGINT NOT NULL AUTO_INCREMENT,
    contract_id BIGINT NOT NULL,
    raised_by_id BIGINT NOT NULL,
    assigned_admin_id BIGINT NULL,
    status VARCHAR(20) NOT NULL,
    customer_statement VARCHAR(2000) NULL,
    caretaker_statement VARCHAR(2000) NULL,
    admin_resolution_note VARCHAR(2000) NULL,
    created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    resolved_at TIMESTAMP(6) NULL DEFAULT NULL,
    CONSTRAINT pk_payment_disputes PRIMARY KEY (id),
    CONSTRAINT fk_payment_disputes_contract FOREIGN KEY (contract_id) REFERENCES hire_contracts (id),
    CONSTRAINT fk_payment_disputes_raised_by FOREIGN KEY (raised_by_id) REFERENCES users (id),
    CONSTRAINT fk_payment_disputes_admin FOREIGN KEY (assigned_admin_id) REFERENCES users (id),
    CONSTRAINT uq_payment_disputes_contract UNIQUE (contract_id),
    CONSTRAINT chk_payment_disputes_status CHECK (status IN ('OPEN', 'UNDER_REVIEW', 'RESOLVED'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE INDEX idx_payment_disputes_status_created
    ON payment_disputes (status, created_at);
CREATE INDEX idx_payment_disputes_assigned_admin
    ON payment_disputes (assigned_admin_id, status);
