export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      about_roadmap_items: {
        Row: {
          category: string
          change_note_en: string | null
          change_note_ky: string | null
          change_note_ru: string | null
          completed_on: string | null
          created_at: string
          description_en: string | null
          description_ky: string | null
          description_ru: string | null
          first_published_at: string | null
          id: string
          is_active: boolean
          progress: number | null
          promised_on: string | null
          sort_order: number
          status: string
          target_date: string | null
          target_precision: string | null
          title_en: string | null
          title_ky: string | null
          title_ru: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          change_note_en?: string | null
          change_note_ky?: string | null
          change_note_ru?: string | null
          completed_on?: string | null
          created_at?: string
          description_en?: string | null
          description_ky?: string | null
          description_ru?: string | null
          first_published_at?: string | null
          id?: string
          is_active?: boolean
          progress?: number | null
          promised_on?: string | null
          sort_order?: number
          status?: string
          target_date?: string | null
          target_precision?: string | null
          title_en?: string | null
          title_ky?: string | null
          title_ru: string
          updated_at?: string
        }
        Update: {
          category?: string
          change_note_en?: string | null
          change_note_ky?: string | null
          change_note_ru?: string | null
          completed_on?: string | null
          created_at?: string
          description_en?: string | null
          description_ky?: string | null
          description_ru?: string | null
          first_published_at?: string | null
          id?: string
          is_active?: boolean
          progress?: number | null
          promised_on?: string | null
          sort_order?: number
          status?: string
          target_date?: string | null
          target_precision?: string | null
          title_en?: string | null
          title_ky?: string | null
          title_ru?: string
          updated_at?: string
        }
        Relationships: []
      }
      about_settings: {
        Row: {
          founder_member_id: string | null
          founder_quote_en: string | null
          founder_quote_ky: string | null
          founder_quote_ru: string | null
          founder_story_en: string | null
          founder_story_ky: string | null
          founder_story_ru: string | null
          hero_badge_en: string | null
          hero_badge_ky: string | null
          hero_badge_ru: string | null
          hero_image_alt_en: string | null
          hero_image_alt_ky: string | null
          hero_image_alt_ru: string | null
          hero_image_url: string | null
          hero_lead_en: string | null
          hero_lead_ky: string | null
          hero_lead_ru: string | null
          hero_title_en: string | null
          hero_title_ky: string | null
          hero_title_ru: string | null
          hiring_enabled: boolean
          hiring_text_en: string | null
          hiring_text_ky: string | null
          hiring_text_ru: string | null
          hiring_url: string | null
          id: boolean
          investor_deck_public: boolean
          investor_deck_url: string | null
          investor_email: string | null
          investor_enabled: boolean
          investor_metrics: NonNullable<Json>
          investor_text_en: string | null
          investor_text_ky: string | null
          investor_text_ru: string | null
          investor_title_en: string | null
          investor_title_ky: string | null
          investor_title_ru: string | null
          mission_en: string | null
          mission_ky: string | null
          mission_ru: string | null
          mission_title_en: string | null
          mission_title_ky: string | null
          mission_title_ru: string | null
          roadmap_lead_en: string | null
          roadmap_lead_ky: string | null
          roadmap_lead_ru: string | null
          roadmap_title_en: string | null
          roadmap_title_ky: string | null
          roadmap_title_ru: string | null
          stats_enabled: boolean
          stats_min: number
          summit_en: string | null
          summit_ky: string | null
          summit_ru: string | null
          updated_at: string
          value_cards: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          founder_member_id?: string | null
          founder_quote_en?: string | null
          founder_quote_ky?: string | null
          founder_quote_ru?: string | null
          founder_story_en?: string | null
          founder_story_ky?: string | null
          founder_story_ru?: string | null
          hero_badge_en?: string | null
          hero_badge_ky?: string | null
          hero_badge_ru?: string | null
          hero_image_alt_en?: string | null
          hero_image_alt_ky?: string | null
          hero_image_alt_ru?: string | null
          hero_image_url?: string | null
          hero_lead_en?: string | null
          hero_lead_ky?: string | null
          hero_lead_ru?: string | null
          hero_title_en?: string | null
          hero_title_ky?: string | null
          hero_title_ru?: string | null
          hiring_enabled?: boolean
          hiring_text_en?: string | null
          hiring_text_ky?: string | null
          hiring_text_ru?: string | null
          hiring_url?: string | null
          id?: boolean
          investor_deck_public?: boolean
          investor_deck_url?: string | null
          investor_email?: string | null
          investor_enabled?: boolean
          investor_metrics?: NonNullable<Json>
          investor_text_en?: string | null
          investor_text_ky?: string | null
          investor_text_ru?: string | null
          investor_title_en?: string | null
          investor_title_ky?: string | null
          investor_title_ru?: string | null
          mission_en?: string | null
          mission_ky?: string | null
          mission_ru?: string | null
          mission_title_en?: string | null
          mission_title_ky?: string | null
          mission_title_ru?: string | null
          roadmap_lead_en?: string | null
          roadmap_lead_ky?: string | null
          roadmap_lead_ru?: string | null
          roadmap_title_en?: string | null
          roadmap_title_ky?: string | null
          roadmap_title_ru?: string | null
          stats_enabled?: boolean
          stats_min?: number
          summit_en?: string | null
          summit_ky?: string | null
          summit_ru?: string | null
          updated_at?: string
          value_cards?: NonNullable<Json>
        }
        Update: {
          founder_member_id?: string | null
          founder_quote_en?: string | null
          founder_quote_ky?: string | null
          founder_quote_ru?: string | null
          founder_story_en?: string | null
          founder_story_ky?: string | null
          founder_story_ru?: string | null
          hero_badge_en?: string | null
          hero_badge_ky?: string | null
          hero_badge_ru?: string | null
          hero_image_alt_en?: string | null
          hero_image_alt_ky?: string | null
          hero_image_alt_ru?: string | null
          hero_image_url?: string | null
          hero_lead_en?: string | null
          hero_lead_ky?: string | null
          hero_lead_ru?: string | null
          hero_title_en?: string | null
          hero_title_ky?: string | null
          hero_title_ru?: string | null
          hiring_enabled?: boolean
          hiring_text_en?: string | null
          hiring_text_ky?: string | null
          hiring_text_ru?: string | null
          hiring_url?: string | null
          id?: boolean
          investor_deck_public?: boolean
          investor_deck_url?: string | null
          investor_email?: string | null
          investor_enabled?: boolean
          investor_metrics?: NonNullable<Json>
          investor_text_en?: string | null
          investor_text_ky?: string | null
          investor_text_ru?: string | null
          investor_title_en?: string | null
          investor_title_ky?: string | null
          investor_title_ru?: string | null
          mission_en?: string | null
          mission_ky?: string | null
          mission_ru?: string | null
          mission_title_en?: string | null
          mission_title_ky?: string | null
          mission_title_ru?: string | null
          roadmap_lead_en?: string | null
          roadmap_lead_ky?: string | null
          roadmap_lead_ru?: string | null
          roadmap_title_en?: string | null
          roadmap_title_ky?: string | null
          roadmap_title_ru?: string | null
          stats_enabled?: boolean
          stats_min?: number
          summit_en?: string | null
          summit_ky?: string | null
          summit_ru?: string | null
          updated_at?: string
          value_cards?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "about_settings_founder_member_id_fkey"
            columns: ["founder_member_id"]
            isOneToOne: false
            referencedRelation: "about_team_members"
            referencedColumns: ["id"]
          },
        ]
      }
      about_team_members: {
        Row: {
          bio_en: string | null
          bio_ky: string | null
          bio_ru: string | null
          created_at: string
          fun_fact_en: string | null
          fun_fact_ky: string | null
          fun_fact_ru: string | null
          id: string
          instagram_url: string | null
          is_active: boolean
          linkedin_url: string | null
          member_group: string
          name_en: string | null
          name_ky: string | null
          name_ru: string
          photo_url: string | null
          role_en: string | null
          role_ky: string | null
          role_ru: string | null
          sort_order: number
          telegram_url: string | null
          updated_at: string
          website_url: string | null
        }
        ComputedFields: never
        Insert: {
          bio_en?: string | null
          bio_ky?: string | null
          bio_ru?: string | null
          created_at?: string
          fun_fact_en?: string | null
          fun_fact_ky?: string | null
          fun_fact_ru?: string | null
          id?: string
          instagram_url?: string | null
          is_active?: boolean
          linkedin_url?: string | null
          member_group?: string
          name_en?: string | null
          name_ky?: string | null
          name_ru: string
          photo_url?: string | null
          role_en?: string | null
          role_ky?: string | null
          role_ru?: string | null
          sort_order?: number
          telegram_url?: string | null
          updated_at?: string
          website_url?: string | null
        }
        Update: {
          bio_en?: string | null
          bio_ky?: string | null
          bio_ru?: string | null
          created_at?: string
          fun_fact_en?: string | null
          fun_fact_ky?: string | null
          fun_fact_ru?: string | null
          id?: string
          instagram_url?: string | null
          is_active?: boolean
          linkedin_url?: string | null
          member_group?: string
          name_en?: string | null
          name_ky?: string | null
          name_ru?: string
          photo_url?: string | null
          role_en?: string | null
          role_ky?: string | null
          role_ru?: string | null
          sort_order?: number
          telegram_url?: string | null
          updated_at?: string
          website_url?: string | null
        }
        Relationships: []
      }
      admin_audit_log: {
        Row: {
          action: string
          admin_id: string | null
          created_at: string
          entity: string
          entity_id: string | null
          id: string
          new_value: Json | null
          old_value: Json | null
        }
        ComputedFields: never
        Insert: {
          action: string
          admin_id?: string | null
          created_at?: string
          entity: string
          entity_id?: string | null
          id?: string
          new_value?: Json | null
          old_value?: Json | null
        }
        Update: {
          action?: string
          admin_id?: string | null
          created_at?: string
          entity?: string
          entity_id?: string | null
          id?: string
          new_value?: Json | null
          old_value?: Json | null
        }
        Relationships: []
      }
      app_errors: {
        Row: {
          created_at: string
          fingerprint: string
          id: number
          lang: string | null
          message: string
          path: string | null
          release: string | null
          sender: string | null
          source: string
          stack: string | null
          user_agent: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          fingerprint: string
          id?: never
          lang?: string | null
          message?: string
          path?: string | null
          release?: string | null
          sender?: string | null
          source: string
          stack?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          fingerprint?: string
          id?: never
          lang?: string | null
          message?: string
          path?: string | null
          release?: string | null
          sender?: string | null
          source?: string
          stack?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      apple_settings: {
        Row: {
          cron_secret: string
          function_url: string | null
          id: boolean
          last_run_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cron_secret?: string
          function_url?: string | null
          id?: boolean
          last_run_at?: string | null
          updated_at?: string
        }
        Update: {
          cron_secret?: string
          function_url?: string | null
          id?: boolean
          last_run_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      apple_token_revocations: {
        Row: {
          attempts: number
          client_id: string
          id: number
          last_error: string | null
          next_attempt_at: string
          queued_at: string
          refresh_token: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          client_id: string
          id?: never
          last_error?: string | null
          next_attempt_at?: string
          queued_at?: string
          refresh_token: string
        }
        Update: {
          attempts?: number
          client_id?: string
          id?: never
          last_error?: string | null
          next_attempt_at?: string
          queued_at?: string
          refresh_token?: string
        }
        Relationships: []
      }
      apple_tokens: {
        Row: {
          client_id: string
          created_at: string
          refresh_token: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          client_id: string
          created_at?: string
          refresh_token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          client_id?: string
          created_at?: string
          refresh_token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      battle_overtakes: {
        Row: {
          battle_region: string
          created_at: string
          id: number
          passed_region: string
          place: number
          season_id: string
        }
        ComputedFields: never
        Insert: {
          battle_region: string
          created_at?: string
          id?: number
          passed_region: string
          place: number
          season_id: string
        }
        Update: {
          battle_region?: string
          created_at?: string
          id?: number
          passed_region?: string
          place?: number
          season_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "battle_overtakes_battle_region_fkey"
            columns: ["battle_region"]
            isOneToOne: false
            referencedRelation: "battle_regions"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "battle_overtakes_passed_region_fkey"
            columns: ["passed_region"]
            isOneToOne: false
            referencedRelation: "battle_regions"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "battle_overtakes_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "battle_seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      battle_participants: {
        Row: {
          battle_region: string
          city: string | null
          join_no: number | null
          joined_at: string
          left_at: string | null
          region_changed_at: string | null
          rules_accepted_at: string
          show_city: boolean
          show_in_ranking: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          battle_region: string
          city?: string | null
          join_no?: number | null
          joined_at?: string
          left_at?: string | null
          region_changed_at?: string | null
          rules_accepted_at?: string
          show_city?: boolean
          show_in_ranking?: boolean
          user_id: string
        }
        Update: {
          battle_region?: string
          city?: string | null
          join_no?: number | null
          joined_at?: string
          left_at?: string | null
          region_changed_at?: string | null
          rules_accepted_at?: string
          show_city?: boolean
          show_in_ranking?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "battle_participants_battle_region_fkey"
            columns: ["battle_region"]
            isOneToOne: false
            referencedRelation: "battle_regions"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "battle_participants_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      battle_point_rows: {
        Row: {
          amount: number
          battle_region: string
          ledger_id: number
          season_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount: number
          battle_region: string
          ledger_id: number
          season_id: string
          user_id: string
        }
        Update: {
          amount?: number
          battle_region?: string
          ledger_id?: number
          season_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "battle_point_rows_battle_region_fkey"
            columns: ["battle_region"]
            isOneToOne: false
            referencedRelation: "battle_regions"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "battle_point_rows_ledger_id_fkey"
            columns: ["ledger_id"]
            isOneToOne: false
            referencedRelation: "xp_ledger"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "battle_point_rows_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "battle_seasons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "battle_point_rows_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      battle_region_places: {
        Row: {
          battle_region: string
          place: number
          points: number
          season_id: string
        }
        ComputedFields: never
        Insert: {
          battle_region: string
          place: number
          points: number
          season_id: string
        }
        Update: {
          battle_region?: string
          place?: number
          points?: number
          season_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "battle_region_places_battle_region_fkey"
            columns: ["battle_region"]
            isOneToOne: false
            referencedRelation: "battle_regions"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "battle_region_places_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "battle_seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      battle_regions: {
        Row: {
          code: string
          is_city: boolean
          names: NonNullable<Json>
          region_id: string | null
          sort: number
        }
        ComputedFields: never
        Insert: {
          code: string
          is_city?: boolean
          names: NonNullable<Json>
          region_id?: string | null
          sort: number
        }
        Update: {
          code?: string
          is_city?: boolean
          names?: NonNullable<Json>
          region_id?: string | null
          sort?: number
        }
        Relationships: [
          {
            foreignKeyName: "battle_regions_region_id_fkey"
            columns: ["region_id"]
            isOneToOne: false
            referencedRelation: "regions"
            referencedColumns: ["id"]
          },
        ]
      }
      battle_season_awards: {
        Row: {
          code: string
          season_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          season_id: string
          user_id: string
        }
        Update: {
          code?: string
          season_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "battle_season_awards_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "battle_seasons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "battle_season_awards_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      battle_season_members: {
        Row: {
          battle_region: string
          season_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          battle_region: string
          season_id: string
          user_id: string
        }
        Update: {
          battle_region?: string
          season_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "battle_season_members_battle_region_fkey"
            columns: ["battle_region"]
            isOneToOne: false
            referencedRelation: "battle_regions"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "battle_season_members_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "battle_seasons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "battle_season_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      battle_season_points: {
        Row: {
          battle_region: string
          points: number
          season_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          battle_region: string
          points?: number
          season_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          battle_region?: string
          points?: number
          season_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "battle_season_points_battle_region_fkey"
            columns: ["battle_region"]
            isOneToOne: false
            referencedRelation: "battle_regions"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "battle_season_points_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "battle_seasons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "battle_season_points_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      battle_season_results: {
        Row: {
          battle_region: string
          participants: number
          place: number
          points: number
          season_id: string
        }
        ComputedFields: never
        Insert: {
          battle_region: string
          participants: number
          place: number
          points: number
          season_id: string
        }
        Update: {
          battle_region?: string
          participants?: number
          place?: number
          points?: number
          season_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "battle_season_results_battle_region_fkey"
            columns: ["battle_region"]
            isOneToOne: false
            referencedRelation: "battle_regions"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "battle_season_results_season_id_fkey"
            columns: ["season_id"]
            isOneToOne: false
            referencedRelation: "battle_seasons"
            referencedColumns: ["id"]
          },
        ]
      }
      battle_seasons: {
        Row: {
          closed_at: string | null
          created_at: string
          ends_at: string
          id: string
          names: NonNullable<Json>
          starts_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          closed_at?: string | null
          created_at?: string
          ends_at: string
          id?: string
          names: NonNullable<Json>
          starts_at: string
          status?: string
        }
        Update: {
          closed_at?: string | null
          created_at?: string
          ends_at?: string
          id?: string
          names?: NonNullable<Json>
          starts_at?: string
          status?: string
        }
        Relationships: []
      }
      booking_attendance: {
        Row: {
          booking_id: string
          marked_at: string
          marked_by: string
          status: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          marked_at?: string
          marked_by: string
          status: string
        }
        Update: {
          booking_id?: string
          marked_at?: string
          marked_by?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_attendance_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_chat_reads: {
        Row: {
          booking_id: string
          read_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          read_at?: string
          user_id: string
        }
        Update: {
          booking_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_chat_reads_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_chat_reads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_email_settings: {
        Row: {
          cron_secret: string
          function_url: string | null
          id: boolean
          last_run_at: string | null
          site_url: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cron_secret?: string
          function_url?: string | null
          id?: boolean
          last_run_at?: string | null
          site_url?: string
          updated_at?: string
        }
        Update: {
          cron_secret?: string
          function_url?: string | null
          id?: boolean
          last_run_at?: string | null
          site_url?: string
          updated_at?: string
        }
        Relationships: []
      }
      booking_emails: {
        Row: {
          attempts: number
          booking_id: string | null
          created_at: string
          data: NonNullable<Json>
          dedupe_key: string
          failed_at: string | null
          hotel_request_id: string | null
          id: string
          kind: string
          lang: string
          last_error: string | null
          locked_at: string | null
          provider_id: string | null
          sent_at: string | null
          status: string
          to_email: string
          tour_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          booking_id?: string | null
          created_at?: string
          data?: NonNullable<Json>
          dedupe_key: string
          failed_at?: string | null
          hotel_request_id?: string | null
          id?: string
          kind: string
          lang?: string
          last_error?: string | null
          locked_at?: string | null
          provider_id?: string | null
          sent_at?: string | null
          status?: string
          to_email: string
          tour_id?: string | null
        }
        Update: {
          attempts?: number
          booking_id?: string | null
          created_at?: string
          data?: NonNullable<Json>
          dedupe_key?: string
          failed_at?: string | null
          hotel_request_id?: string | null
          id?: string
          kind?: string
          lang?: string
          last_error?: string | null
          locked_at?: string | null
          provider_id?: string | null
          sent_at?: string | null
          status?: string
          to_email?: string
          tour_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "booking_emails_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_emails_hotel_request_id_fkey"
            columns: ["hotel_request_id"]
            isOneToOne: false
            referencedRelation: "hotel_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_emails_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_messages: {
        Row: {
          body: string
          booking_id: string
          created_at: string
          id: string
          sender_id: string
          sender_role: string
        }
        ComputedFields: never
        Insert: {
          body: string
          booking_id: string
          created_at?: string
          id?: string
          sender_id: string
          sender_role: string
        }
        Update: {
          body?: string
          booking_id?: string
          created_at?: string
          id?: string
          sender_id?: string
          sender_role?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_messages_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_nudge_log: {
        Row: {
          announced_at: string | null
          booking_id: string
          created_at: string
          rule: string
        }
        ComputedFields: never
        Insert: {
          announced_at?: string | null
          booking_id: string
          created_at?: string
          rule: string
        }
        Update: {
          announced_at?: string | null
          booking_id?: string
          created_at?: string
          rule?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_nudge_log_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_status_history: {
        Row: {
          booking_id: string
          changed_by: string | null
          changed_by_role: string | null
          created_at: string
          from_status: string | null
          id: string
          reason: string | null
          to_status: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          changed_by?: string | null
          changed_by_role?: string | null
          created_at?: string
          from_status?: string | null
          id?: string
          reason?: string | null
          to_status: string
        }
        Update: {
          booking_id?: string
          changed_by?: string | null
          changed_by_role?: string | null
          created_at?: string
          from_status?: string | null
          id?: string
          reason?: string | null
          to_status?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_status_history_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      bookings: {
        Row: {
          cancel_reason: string | null
          comment: string | null
          contact_email: string | null
          contact_name: string
          contact_phone: string
          created_at: string
          departure_id: string | null
          desired_date: string
          group_trip_id: string | null
          id: string
          is_demo: boolean
          language: string
          league_discount: Json | null
          participants_count: number
          status: string
          status_changed_at: string | null
          tour_id: string
          tourist_id: string | null
          updated_at: string
          _league_discount_people: string[] | null
        }
        ComputedFields: "_league_discount_people"
        Insert: {
          cancel_reason?: string | null
          comment?: string | null
          contact_email?: string | null
          contact_name: string
          contact_phone: string
          created_at?: string
          departure_id?: string | null
          desired_date: string
          group_trip_id?: string | null
          id?: string
          is_demo?: boolean
          language?: string
          league_discount?: Json | null
          participants_count?: number
          status?: string
          status_changed_at?: string | null
          tour_id: string
          tourist_id?: string | null
          updated_at?: string
        }
        Update: {
          cancel_reason?: string | null
          comment?: string | null
          contact_email?: string | null
          contact_name?: string
          contact_phone?: string
          created_at?: string
          departure_id?: string | null
          desired_date?: string
          group_trip_id?: string | null
          id?: string
          is_demo?: boolean
          language?: string
          league_discount?: Json | null
          participants_count?: number
          status?: string
          status_changed_at?: string | null
          tour_id?: string
          tourist_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bookings_departure_id_fkey"
            columns: ["departure_id"]
            isOneToOne: false
            referencedRelation: "tour_departures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_group_trip_id_fkey"
            columns: ["group_trip_id"]
            isOneToOne: false
            referencedRelation: "group_trips"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "bookings_tourist_id_fkey"
            columns: ["tourist_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          cover_alt_en: string | null
          cover_alt_ru: string | null
          cover_focal_x: number
          cover_focal_y: number
          cover_url: string | null
          created_at: string
          gold_until: string | null
          icon: string | null
          id: string
          is_active: boolean
          is_gold: boolean
          name_en: string
          name_ru: string
          names: NonNullable<Json>
          slug: string
          sort_order: number
          synonyms: string[]
        }
        ComputedFields: never
        Insert: {
          cover_alt_en?: string | null
          cover_alt_ru?: string | null
          cover_focal_x?: number
          cover_focal_y?: number
          cover_url?: string | null
          created_at?: string
          gold_until?: string | null
          icon?: string | null
          id?: string
          is_active?: boolean
          is_gold?: boolean
          name_en: string
          name_ru: string
          names?: NonNullable<Json>
          slug: string
          sort_order?: number
          synonyms?: string[]
        }
        Update: {
          cover_alt_en?: string | null
          cover_alt_ru?: string | null
          cover_focal_x?: number
          cover_focal_y?: number
          cover_url?: string | null
          created_at?: string
          gold_until?: string | null
          icon?: string | null
          id?: string
          is_active?: boolean
          is_gold?: boolean
          name_en?: string
          name_ru?: string
          names?: NonNullable<Json>
          slug?: string
          sort_order?: number
          synonyms?: string[]
        }
        Relationships: []
      }
      cc_migration_marks: {
        Row: {
          applied_at: string
          name: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string
          name: string
        }
        Update: {
          applied_at?: string
          name?: string
        }
        Relationships: []
      }
      chat_filter_hits: {
        Row: {
          category: string | null
          created_at: string
          id: number
          kind: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          category?: string | null
          created_at?: string
          id?: never
          kind: string
          user_id: string
        }
        Update: {
          category?: string | null
          created_at?: string
          id?: never
          kind?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_filter_hits_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_filter_terms: {
        Row: {
          active: boolean
          category: string
          created_at: string
          created_by: string | null
          id: string
          mode: string
          note: string | null
          pattern: string
          prefix: boolean
          stem: string
          term: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          category: string
          created_at?: string
          created_by?: string | null
          id?: string
          mode: string
          note?: string | null
          pattern?: string
          prefix?: boolean
          stem?: string
          term: string
          updated_at?: string
        }
        Update: {
          active?: boolean
          category?: string
          created_at?: string
          created_by?: string | null
          id?: string
          mode?: string
          note?: string | null
          pattern?: string
          prefix?: boolean
          stem?: string
          term?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_filter_terms_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_reports: {
        Row: {
          booking_id: string | null
          comment: string | null
          context: string | null
          created_at: string
          id: string
          kind: string
          messages: NonNullable<Json>
          note: string | null
          reason: string
          reporter_id: string | null
          reporter_name: string | null
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
          target_id: string | null
          target_name: string | null
        }
        ComputedFields: never
        Insert: {
          booking_id?: string | null
          comment?: string | null
          context?: string | null
          created_at?: string
          id?: string
          kind: string
          messages?: NonNullable<Json>
          note?: string | null
          reason: string
          reporter_id?: string | null
          reporter_name?: string | null
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          target_id?: string | null
          target_name?: string | null
        }
        Update: {
          booking_id?: string | null
          comment?: string | null
          context?: string | null
          created_at?: string
          id?: string
          kind?: string
          messages?: NonNullable<Json>
          note?: string | null
          reason?: string
          reporter_id?: string | null
          reporter_name?: string | null
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          target_id?: string | null
          target_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chat_reports_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_reports_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_reports_target_id_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_restrictions: {
        Row: {
          auto: boolean
          auto_filter: boolean
          auto_reports: boolean
          manual_until: string | null
          muted_until: string | null
          reason: string | null
          set_by: string | null
          updated_at: string
          user_id: string
          warned_at: string | null
        }
        ComputedFields: never
        Insert: {
          auto?: boolean
          auto_filter?: boolean
          auto_reports?: boolean
          manual_until?: string | null
          muted_until?: string | null
          reason?: string | null
          set_by?: string | null
          updated_at?: string
          user_id: string
          warned_at?: string | null
        }
        Update: {
          auto?: boolean
          auto_filter?: boolean
          auto_reports?: boolean
          manual_until?: string | null
          muted_until?: string | null
          reason?: string | null
          set_by?: string | null
          updated_at?: string
          user_id?: string
          warned_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chat_restrictions_set_by_fkey"
            columns: ["set_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_restrictions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_sends: {
        Row: {
          blocked: string | null
          client_id: string
          created_at: string
          kind: string
          message_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          blocked?: string | null
          client_id: string
          created_at?: string
          kind: string
          message_id?: string | null
          user_id: string
        }
        Update: {
          blocked?: string | null
          client_id?: string
          created_at?: string
          kind?: string
          message_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_sends_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_signals: {
        Row: {
          categories: string[]
          count: number
          first_at: string
          id: string
          kind: string
          last_at: string
          note: string | null
          resolution: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          categories?: string[]
          count?: number
          first_at?: string
          id?: string
          kind: string
          last_at?: string
          note?: string | null
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          user_id: string
        }
        Update: {
          categories?: string[]
          count?: number
          first_at?: string
          id?: string
          kind?: string
          last_at?: string
          note?: string | null
          resolution?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "chat_signals_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_signals_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      contest_comments: {
        Row: {
          contest_id: string
          created_at: string
          edited_at: string | null
          entry_id: string
          id: string
          is_counted: boolean
          is_demo: boolean
          status: string
          text: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          contest_id: string
          created_at?: string
          edited_at?: string | null
          entry_id: string
          id?: string
          is_counted?: boolean
          is_demo?: boolean
          status?: string
          text: string
          user_id: string
        }
        Update: {
          contest_id?: string
          created_at?: string
          edited_at?: string | null
          entry_id?: string
          id?: string
          is_counted?: boolean
          is_demo?: boolean
          status?: string
          text?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contest_comments_contest_id_fkey"
            columns: ["contest_id"]
            isOneToOne: false
            referencedRelation: "contests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contest_comments_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "contest_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contest_comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      contest_email_settings: {
        Row: {
          cron_secret: string
          function_url: string | null
          id: boolean
          last_run_at: string | null
          site_url: string
        }
        ComputedFields: never
        Insert: {
          cron_secret?: string
          function_url?: string | null
          id?: boolean
          last_run_at?: string | null
          site_url: string
        }
        Update: {
          cron_secret?: string
          function_url?: string | null
          id?: boolean
          last_run_at?: string | null
          site_url?: string
        }
        Relationships: []
      }
      contest_emails: {
        Row: {
          attempts: number
          contest_id: string
          created_at: string
          dedupe_key: string
          entry_id: string | null
          failed_at: string | null
          id: string
          kind: string
          last_error: string | null
          locked_at: string | null
          provider_id: string | null
          sent_at: string | null
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          contest_id: string
          created_at?: string
          dedupe_key: string
          entry_id?: string | null
          failed_at?: string | null
          id?: string
          kind: string
          last_error?: string | null
          locked_at?: string | null
          provider_id?: string | null
          sent_at?: string | null
          status?: string
          user_id: string
        }
        Update: {
          attempts?: number
          contest_id?: string
          created_at?: string
          dedupe_key?: string
          entry_id?: string | null
          failed_at?: string | null
          id?: string
          kind?: string
          last_error?: string | null
          locked_at?: string | null
          provider_id?: string | null
          sent_at?: string | null
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contest_emails_contest_id_fkey"
            columns: ["contest_id"]
            isOneToOne: false
            referencedRelation: "contests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contest_emails_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "contest_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contest_emails_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      contest_entries: {
        Row: {
          adult_confirmed_at: string | null
          approved_at: string | null
          consent_license_at: string | null
          consent_rules_at: string | null
          contest_id: string
          counted_comments_count: number
          created_at: string
          id: string
          instagram_handle_snapshot: string | null
          instagram_post_url: string | null
          is_audience_award: boolean
          is_demo: boolean
          is_pinned: boolean
          jury_score: number | null
          likes_count: number
          location_id: string | null
          photo_height: number
          photo_path: string | null
          photo_url: string | null
          photo_width: number
          place: number | null
          rejection_reason: string | null
          score: number
          status: string
          story: string | null
          title: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          adult_confirmed_at?: string | null
          approved_at?: string | null
          consent_license_at?: string | null
          consent_rules_at?: string | null
          contest_id: string
          counted_comments_count?: number
          created_at?: string
          id?: string
          instagram_handle_snapshot?: string | null
          instagram_post_url?: string | null
          is_audience_award?: boolean
          is_demo?: boolean
          is_pinned?: boolean
          jury_score?: number | null
          likes_count?: number
          location_id?: string | null
          photo_height: number
          photo_path?: string | null
          photo_url?: string | null
          photo_width: number
          place?: number | null
          rejection_reason?: string | null
          score?: number
          status?: string
          story?: string | null
          title?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          adult_confirmed_at?: string | null
          approved_at?: string | null
          consent_license_at?: string | null
          consent_rules_at?: string | null
          contest_id?: string
          counted_comments_count?: number
          created_at?: string
          id?: string
          instagram_handle_snapshot?: string | null
          instagram_post_url?: string | null
          is_audience_award?: boolean
          is_demo?: boolean
          is_pinned?: boolean
          jury_score?: number | null
          likes_count?: number
          location_id?: string | null
          photo_height?: number
          photo_path?: string | null
          photo_url?: string | null
          photo_width?: number
          place?: number | null
          rejection_reason?: string | null
          score?: number
          status?: string
          story?: string | null
          title?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contest_entries_contest_id_fkey"
            columns: ["contest_id"]
            isOneToOne: false
            referencedRelation: "contests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contest_entries_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contest_entries_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      contest_events: {
        Row: {
          contest_id: string
          created_at: string
          id: string
          payload: NonNullable<Json>
          processed_at: string | null
          type: string
        }
        ComputedFields: never
        Insert: {
          contest_id: string
          created_at?: string
          id?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          type: string
        }
        Update: {
          contest_id?: string
          created_at?: string
          id?: string
          payload?: NonNullable<Json>
          processed_at?: string | null
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "contest_events_contest_id_fkey"
            columns: ["contest_id"]
            isOneToOne: false
            referencedRelation: "contests"
            referencedColumns: ["id"]
          },
        ]
      }
      contest_news_tokens: {
        Row: {
          created_at: string
          token: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          token?: string
          user_id: string
        }
        Update: {
          created_at?: string
          token?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contest_news_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      contest_reports: {
        Row: {
          comment: string | null
          contest_id: string
          created_at: string
          id: string
          reason: string
          reporter_id: string
          resolved_at: string | null
          resolved_by: string | null
          status: string
          target_id: string
          target_type: string
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          contest_id: string
          created_at?: string
          id?: string
          reason: string
          reporter_id: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          target_id: string
          target_type: string
        }
        Update: {
          comment?: string | null
          contest_id?: string
          created_at?: string
          id?: string
          reason?: string
          reporter_id?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          target_id?: string
          target_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "contest_reports_contest_id_fkey"
            columns: ["contest_id"]
            isOneToOne: false
            referencedRelation: "contests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contest_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      contest_translations: {
        Row: {
          contest_id: string
          created_at: string
          id: string
          is_demo: boolean
          lang: string
          prizes: string | null
          rules: string | null
          short_description: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          contest_id: string
          created_at?: string
          id?: string
          is_demo?: boolean
          lang: string
          prizes?: string | null
          rules?: string | null
          short_description?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          contest_id?: string
          created_at?: string
          id?: string
          is_demo?: boolean
          lang?: string
          prizes?: string | null
          rules?: string | null
          short_description?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "contest_translations_contest_id_fkey"
            columns: ["contest_id"]
            isOneToOne: false
            referencedRelation: "contests"
            referencedColumns: ["id"]
          },
        ]
      }
      contest_votes: {
        Row: {
          annulled_by: string | null
          annulled_reason: string | null
          contest_id: string
          created_at: string
          entry_id: string
          id: string
          is_annulled: boolean
          user_id: string
        }
        ComputedFields: never
        Insert: {
          annulled_by?: string | null
          annulled_reason?: string | null
          contest_id: string
          created_at?: string
          entry_id: string
          id?: string
          is_annulled?: boolean
          user_id: string
        }
        Update: {
          annulled_by?: string | null
          annulled_reason?: string | null
          contest_id?: string
          created_at?: string
          entry_id?: string
          id?: string
          is_annulled?: boolean
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "contest_votes_contest_id_fkey"
            columns: ["contest_id"]
            isOneToOne: false
            referencedRelation: "contests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contest_votes_entry_id_fkey"
            columns: ["entry_id"]
            isOneToOne: false
            referencedRelation: "contest_entries"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "contest_votes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      contests: {
        Row: {
          announced_at: string | null
          audience_award: boolean
          comment_weight: number
          comments_enabled: boolean
          cover_url: string | null
          created_at: string
          created_by: string | null
          entries_close_at: string | null
          entries_open_at: string | null
          id: string
          is_demo: boolean
          jury_weight: number
          like_weight: number
          max_entries_per_user: number
          max_likes_per_user: number
          min_comment_length: number
          min_photo_width: number
          min_voter_account_age_days: number
          original_language: string
          premoderate_comments: boolean
          premoderate_entries: boolean
          prize_places: number
          prizes: string | null
          require_adult: boolean
          require_instagram_handle: boolean
          require_instagram_post: boolean
          results_due_at: string | null
          results_published_at: string | null
          rules: string | null
          short_description: string | null
          show_counts_during_voting: boolean
          slug: string
          status: string
          title: string
          updated_at: string
          voting_close_at: string | null
          voting_open_at: string | null
          winner_mode: string
          contest_compute_results: {
            entry_id: string
            is_audience_award: boolean
            place: number
          } | null
          contest_counts_public: boolean | null
          contest_entries_open: boolean | null
          contest_results_json: Json | null
          contest_voting_open: boolean | null
        }
        ComputedFields:
          | "contest_compute_results"
          | "contest_counts_public"
          | "contest_entries_open"
          | "contest_results_json"
          | "contest_voting_open"
        Insert: {
          announced_at?: string | null
          audience_award?: boolean
          comment_weight?: number
          comments_enabled?: boolean
          cover_url?: string | null
          created_at?: string
          created_by?: string | null
          entries_close_at?: string | null
          entries_open_at?: string | null
          id?: string
          is_demo?: boolean
          jury_weight?: number
          like_weight?: number
          max_entries_per_user?: number
          max_likes_per_user?: number
          min_comment_length?: number
          min_photo_width?: number
          min_voter_account_age_days?: number
          original_language?: string
          premoderate_comments?: boolean
          premoderate_entries?: boolean
          prize_places?: number
          prizes?: string | null
          require_adult?: boolean
          require_instagram_handle?: boolean
          require_instagram_post?: boolean
          results_due_at?: string | null
          results_published_at?: string | null
          rules?: string | null
          short_description?: string | null
          show_counts_during_voting?: boolean
          slug: string
          status?: string
          title: string
          updated_at?: string
          voting_close_at?: string | null
          voting_open_at?: string | null
          winner_mode?: string
        }
        Update: {
          announced_at?: string | null
          audience_award?: boolean
          comment_weight?: number
          comments_enabled?: boolean
          cover_url?: string | null
          created_at?: string
          created_by?: string | null
          entries_close_at?: string | null
          entries_open_at?: string | null
          id?: string
          is_demo?: boolean
          jury_weight?: number
          like_weight?: number
          max_entries_per_user?: number
          max_likes_per_user?: number
          min_comment_length?: number
          min_photo_width?: number
          min_voter_account_age_days?: number
          original_language?: string
          premoderate_comments?: boolean
          premoderate_entries?: boolean
          prize_places?: number
          prizes?: string | null
          require_adult?: boolean
          require_instagram_handle?: boolean
          require_instagram_post?: boolean
          results_due_at?: string | null
          results_published_at?: string | null
          rules?: string | null
          short_description?: string | null
          show_counts_during_voting?: boolean
          slug?: string
          status?: string
          title?: string
          updated_at?: string
          voting_close_at?: string | null
          voting_open_at?: string | null
          winner_mode?: string
        }
        Relationships: []
      }
      departure_waitlist: {
        Row: {
          created_at: string
          departure_id: string
          notified_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          departure_id: string
          notified_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          departure_id?: string
          notified_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "departure_waitlist_departure_id_fkey"
            columns: ["departure_id"]
            isOneToOne: false
            referencedRelation: "tour_departures"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "departure_waitlist_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      esim_emails: {
        Row: {
          attempts: number
          created_at: string
          data: NonNullable<Json>
          dedupe_key: string
          failed_at: string | null
          id: string
          kind: string
          lang: string
          last_error: string | null
          locked_at: string | null
          order_id: string | null
          provider_id: string | null
          sent_at: string | null
          status: string
          to_email: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          data?: NonNullable<Json>
          dedupe_key: string
          failed_at?: string | null
          id?: string
          kind: string
          lang?: string
          last_error?: string | null
          locked_at?: string | null
          order_id?: string | null
          provider_id?: string | null
          sent_at?: string | null
          status?: string
          to_email: string
        }
        Update: {
          attempts?: number
          created_at?: string
          data?: NonNullable<Json>
          dedupe_key?: string
          failed_at?: string | null
          id?: string
          kind?: string
          lang?: string
          last_error?: string | null
          locked_at?: string | null
          order_id?: string | null
          provider_id?: string | null
          sent_at?: string | null
          status?: string
          to_email?: string
        }
        Relationships: [
          {
            foreignKeyName: "esim_emails_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "esim_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      esim_installations: {
        Row: {
          ciphertext: string
          created_at: string
          iv: string
          key_version: number
          order_id: string
        }
        ComputedFields: never
        Insert: {
          ciphertext: string
          created_at?: string
          iv: string
          key_version?: number
          order_id: string
        }
        Update: {
          ciphertext?: string
          created_at?: string
          iv?: string
          key_version?: number
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "esim_installations_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: true
            referencedRelation: "esim_orders"
            referencedColumns: ["id"]
          },
        ]
      }
      esim_orders: {
        Row: {
          cancelled_at: string | null
          client_request_id: string
          cost_usd: number
          created_at: string
          error_streak: number
          esim_expires_at: string | null
          failed_at: string | null
          failure_reason: string | null
          hold_reason: string | null
          iccid: string | null
          id: string
          issued_at: string | null
          last_error: string | null
          league_code: string | null
          league_percent: number | null
          locked_until: string | null
          next_attempt_at: string | null
          number: number
          package: NonNullable<Json>
          package_id: string
          paid_at: string | null
          paid_by: string | null
          payment_note: string | null
          polls: number
          price_list_usd: number | null
          price_override: boolean
          price_usd: number
          refund_note: string | null
          refunded_at: string | null
          refunded_by: string | null
          send_attempts: number
          sent_at: string | null
          status: string
          tp_created_at: string | null
          tp_currency: string | null
          tp_order_id: string | null
          tp_price_usd: number | null
          tp_status: string | null
          uncertain: boolean
          updated_at: string
          user_id: string | null
          esim_order_brief: Json | null
        }
        ComputedFields: "esim_order_brief"
        Insert: {
          cancelled_at?: string | null
          client_request_id: string
          cost_usd: number
          created_at?: string
          error_streak?: number
          esim_expires_at?: string | null
          failed_at?: string | null
          failure_reason?: string | null
          hold_reason?: string | null
          iccid?: string | null
          id?: string
          issued_at?: string | null
          last_error?: string | null
          league_code?: string | null
          league_percent?: number | null
          locked_until?: string | null
          next_attempt_at?: string | null
          number?: never
          package: NonNullable<Json>
          package_id: string
          paid_at?: string | null
          paid_by?: string | null
          payment_note?: string | null
          polls?: number
          price_list_usd?: number | null
          price_override?: boolean
          price_usd: number
          refund_note?: string | null
          refunded_at?: string | null
          refunded_by?: string | null
          send_attempts?: number
          sent_at?: string | null
          status?: string
          tp_created_at?: string | null
          tp_currency?: string | null
          tp_order_id?: string | null
          tp_price_usd?: number | null
          tp_status?: string | null
          uncertain?: boolean
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          cancelled_at?: string | null
          client_request_id?: string
          cost_usd?: number
          created_at?: string
          error_streak?: number
          esim_expires_at?: string | null
          failed_at?: string | null
          failure_reason?: string | null
          hold_reason?: string | null
          iccid?: string | null
          id?: string
          issued_at?: string | null
          last_error?: string | null
          league_code?: string | null
          league_percent?: number | null
          locked_until?: string | null
          next_attempt_at?: string | null
          number?: never
          package?: NonNullable<Json>
          package_id?: string
          paid_at?: string | null
          paid_by?: string | null
          payment_note?: string | null
          polls?: number
          price_list_usd?: number | null
          price_override?: boolean
          price_usd?: number
          refund_note?: string | null
          refunded_at?: string | null
          refunded_by?: string | null
          send_attempts?: number
          sent_at?: string | null
          status?: string
          tp_created_at?: string | null
          tp_currency?: string | null
          tp_order_id?: string | null
          tp_price_usd?: number | null
          tp_status?: string | null
          uncertain?: boolean
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "esim_orders_package_id_fkey"
            columns: ["package_id"]
            isOneToOne: false
            referencedRelation: "esim_packages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "esim_orders_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      esim_packages: {
        Row: {
          activation_type: string | null
          code: string
          cost_usd: number
          covered_country_codes: string[]
          created_at: string
          currency: string
          data_allowance_type: string
          data_volume_bytes: number | null
          destination_code: string
          fup_policy: string | null
          id: string
          in_catalog: boolean
          ip_location: string | null
          is_available: boolean
          is_refundable: boolean | null
          name: string
          network_types: string | null
          networks: Json | null
          receives_sms: boolean | null
          synced_at: string
          unused_validity_days: number | null
          validity_days: number | null
        }
        ComputedFields: never
        Insert: {
          activation_type?: string | null
          code: string
          cost_usd: number
          covered_country_codes?: string[]
          created_at?: string
          currency: string
          data_allowance_type: string
          data_volume_bytes?: number | null
          destination_code: string
          fup_policy?: string | null
          id: string
          in_catalog?: boolean
          ip_location?: string | null
          is_available?: boolean
          is_refundable?: boolean | null
          name: string
          network_types?: string | null
          networks?: Json | null
          receives_sms?: boolean | null
          synced_at?: string
          unused_validity_days?: number | null
          validity_days?: number | null
        }
        Update: {
          activation_type?: string | null
          code?: string
          cost_usd?: number
          covered_country_codes?: string[]
          created_at?: string
          currency?: string
          data_allowance_type?: string
          data_volume_bytes?: number | null
          destination_code?: string
          fup_policy?: string | null
          id?: string
          in_catalog?: boolean
          ip_location?: string | null
          is_available?: boolean
          is_refundable?: boolean | null
          name?: string
          network_types?: string | null
          networks?: Json | null
          receives_sms?: boolean | null
          synced_at?: string
          unused_validity_days?: number | null
          validity_days?: number | null
        }
        Relationships: []
      }
      esim_settings: {
        Row: {
          alert_emails: string[]
          available_usd: number | null
          balance_check_requested: boolean
          balance_checked_at: string | null
          balance_currency: string | null
          balance_operations: NonNullable<Json>
          balance_usd: number | null
          catalog_sync_requested: boolean
          catalog_synced_at: string | null
          cron_secret: string
          function_url: string | null
          id: boolean
          install_video_url: string | null
          last_run_at: string | null
          league_discount_enabled: boolean
          low_balance_alerted: boolean
          low_balance_usd: number
          markup_percent: number
          paused_at: string | null
          paused_reason: string | null
          payment_instructions_en: string | null
          payment_instructions_ky: string | null
          payment_instructions_ru: string | null
          payment_qr_url: string | null
          reserved_usd: number | null
          sales_enabled: boolean
          site_url: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alert_emails?: string[]
          available_usd?: number | null
          balance_check_requested?: boolean
          balance_checked_at?: string | null
          balance_currency?: string | null
          balance_operations?: NonNullable<Json>
          balance_usd?: number | null
          catalog_sync_requested?: boolean
          catalog_synced_at?: string | null
          cron_secret?: string
          function_url?: string | null
          id?: boolean
          install_video_url?: string | null
          last_run_at?: string | null
          league_discount_enabled?: boolean
          low_balance_alerted?: boolean
          low_balance_usd?: number
          markup_percent?: number
          paused_at?: string | null
          paused_reason?: string | null
          payment_instructions_en?: string | null
          payment_instructions_ky?: string | null
          payment_instructions_ru?: string | null
          payment_qr_url?: string | null
          reserved_usd?: number | null
          sales_enabled?: boolean
          site_url?: string
          updated_at?: string
        }
        Update: {
          alert_emails?: string[]
          available_usd?: number | null
          balance_check_requested?: boolean
          balance_checked_at?: string | null
          balance_currency?: string | null
          balance_operations?: NonNullable<Json>
          balance_usd?: number | null
          catalog_sync_requested?: boolean
          catalog_synced_at?: string | null
          cron_secret?: string
          function_url?: string | null
          id?: boolean
          install_video_url?: string | null
          last_run_at?: string | null
          league_discount_enabled?: boolean
          low_balance_alerted?: boolean
          low_balance_usd?: number
          markup_percent?: number
          paused_at?: string | null
          paused_reason?: string | null
          payment_instructions_en?: string | null
          payment_instructions_ky?: string | null
          payment_instructions_ru?: string | null
          payment_qr_url?: string | null
          reserved_usd?: number | null
          sales_enabled?: boolean
          site_url?: string
          updated_at?: string
        }
        Relationships: []
      }
      friend_chat_reads: {
        Row: {
          read_at: string
          user_high: string
          user_id: string
          user_low: string
        }
        ComputedFields: never
        Insert: {
          read_at?: string
          user_high: string
          user_id: string
          user_low: string
        }
        Update: {
          read_at?: string
          user_high?: string
          user_id?: string
          user_low?: string
        }
        Relationships: [
          {
            foreignKeyName: "friend_chat_reads_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "friend_chat_reads_user_low_user_high_fkey"
            columns: ["user_low", "user_high"]
            isOneToOne: false
            referencedRelation: "friend_chats"
            referencedColumns: ["user_low", "user_high"]
          },
        ]
      }
      friend_chats: {
        Row: {
          created_at: string
          last_message_at: string | null
          user_high: string
          user_low: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          last_message_at?: string | null
          user_high: string
          user_low: string
        }
        Update: {
          created_at?: string
          last_message_at?: string | null
          user_high?: string
          user_low?: string
        }
        Relationships: [
          {
            foreignKeyName: "friend_chats_user_high_fkey"
            columns: ["user_high"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "friend_chats_user_low_fkey"
            columns: ["user_low"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      friend_messages: {
        Row: {
          body: string
          created_at: string
          id: string
          sender_id: string
          user_high: string
          user_low: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          sender_id: string
          user_high: string
          user_low: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          sender_id?: string
          user_high?: string
          user_low?: string
        }
        Relationships: [
          {
            foreignKeyName: "friend_messages_sender_id_fkey"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "friend_messages_user_low_user_high_fkey"
            columns: ["user_low", "user_high"]
            isOneToOne: false
            referencedRelation: "friend_chats"
            referencedColumns: ["user_low", "user_high"]
          },
        ]
      }
      friendships: {
        Row: {
          accepted_at: string | null
          created_at: string
          requested_by: string
          status: string
          user_high: string
          user_low: string
        }
        ComputedFields: never
        Insert: {
          accepted_at?: string | null
          created_at?: string
          requested_by: string
          status?: string
          user_high: string
          user_low: string
        }
        Update: {
          accepted_at?: string | null
          created_at?: string
          requested_by?: string
          status?: string
          user_high?: string
          user_low?: string
        }
        Relationships: [
          {
            foreignKeyName: "friendships_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "friendships_user_high_fkey"
            columns: ["user_high"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "friendships_user_low_fkey"
            columns: ["user_low"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      game_runs: {
        Row: {
          coins: number | null
          finished_at: string | null
          game: string
          id: string
          metres: number | null
          place: number | null
          points: number | null
          seconds: number | null
          sheep: number | null
          started_at: string
          taken: number | null
          user_id: string
          xp: number
        }
        ComputedFields: never
        Insert: {
          coins?: number | null
          finished_at?: string | null
          game: string
          id?: string
          metres?: number | null
          place?: number | null
          points?: number | null
          seconds?: number | null
          sheep?: number | null
          started_at?: string
          taken?: number | null
          user_id: string
          xp?: number
        }
        Update: {
          coins?: number | null
          finished_at?: string | null
          game?: string
          id?: string
          metres?: number | null
          place?: number | null
          points?: number | null
          seconds?: number | null
          sheep?: number | null
          started_at?: string
          taken?: number | null
          user_id?: string
          xp?: number
        }
        Relationships: [
          {
            foreignKeyName: "game_runs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_trip_members: {
        Row: {
          covered_by: string | null
          created_at: string
          invited_by: string | null
          seats: number
          status: string
          trip_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          covered_by?: string | null
          created_at?: string
          invited_by?: string | null
          seats?: number
          status: string
          trip_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          covered_by?: string | null
          created_at?: string
          invited_by?: string | null
          seats?: number
          status?: string
          trip_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_trip_members_covered_by_fkey"
            columns: ["covered_by"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_trip_members_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_trip_members_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "group_trips"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_trip_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      group_trips: {
        Row: {
          booking_id: string | null
          code: string
          created_at: string
          desired_date: string
          host_id: string
          id: string
          note: string | null
          seats: number
          status: string
          tour_id: string
          updated_at: string
          _trash_close_trip: undefined | null
          _trip_booked: number | null
          _trip_open: boolean | null
        }
        ComputedFields: "_trash_close_trip" | "_trip_booked" | "_trip_open"
        Insert: {
          booking_id?: string | null
          code: string
          created_at?: string
          desired_date: string
          host_id: string
          id?: string
          note?: string | null
          seats: number
          status?: string
          tour_id: string
          updated_at?: string
        }
        Update: {
          booking_id?: string | null
          code?: string
          created_at?: string
          desired_date?: string
          host_id?: string
          id?: string
          note?: string | null
          seats?: number
          status?: string
          tour_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "group_trips_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_trips_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "group_trips_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
        ]
      }
      hike_guides: {
        Row: {
          body_en: NonNullable<Json>
          body_ky: NonNullable<Json>
          body_ru: NonNullable<Json>
          category: string
          cover_url: string | null
          created_at: string
          id: string
          is_published: boolean
          reviewed_by: string | null
          slug: string
          sort_order: number
          summary_en: string | null
          summary_ky: string | null
          summary_ru: string | null
          title_en: string | null
          title_ky: string | null
          title_ru: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body_en?: NonNullable<Json>
          body_ky?: NonNullable<Json>
          body_ru?: NonNullable<Json>
          category: string
          cover_url?: string | null
          created_at?: string
          id?: string
          is_published?: boolean
          reviewed_by?: string | null
          slug: string
          sort_order?: number
          summary_en?: string | null
          summary_ky?: string | null
          summary_ru?: string | null
          title_en?: string | null
          title_ky?: string | null
          title_ru: string
          updated_at?: string
        }
        Update: {
          body_en?: NonNullable<Json>
          body_ky?: NonNullable<Json>
          body_ru?: NonNullable<Json>
          category?: string
          cover_url?: string | null
          created_at?: string
          id?: string
          is_published?: boolean
          reviewed_by?: string | null
          slug?: string
          sort_order?: number
          summary_en?: string | null
          summary_ky?: string | null
          summary_ru?: string | null
          title_en?: string | null
          title_ky?: string | null
          title_ru?: string
          updated_at?: string
        }
        Relationships: []
      }
      home_hero_settings: {
        Row: {
          autoplay_seconds: number
          id: number
          subtitle_en: string | null
          subtitle_ru: string | null
          title_en: string | null
          title_ru: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          autoplay_seconds?: number
          id?: number
          subtitle_en?: string | null
          subtitle_ru?: string | null
          title_en?: string | null
          title_ru?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          autoplay_seconds?: number
          id?: number
          subtitle_en?: string | null
          subtitle_ru?: string | null
          title_en?: string | null
          title_ru?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      home_hero_slides: {
        Row: {
          created_at: string
          id: string
          image_alt_en: string | null
          image_alt_ru: string | null
          image_url: string
          is_active: boolean
          key: string
          label_en: string | null
          label_ru: string
          link_category_id: string | null
          link_max_hours: number | null
          link_query: string | null
          place_label_en: string | null
          place_label_ru: string | null
          place_query_en: string | null
          place_query_ru: string | null
          sort_order: number
          subtitle_en: string | null
          subtitle_ru: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          image_alt_en?: string | null
          image_alt_ru?: string | null
          image_url: string
          is_active?: boolean
          key: string
          label_en?: string | null
          label_ru: string
          link_category_id?: string | null
          link_max_hours?: number | null
          link_query?: string | null
          place_label_en?: string | null
          place_label_ru?: string | null
          place_query_en?: string | null
          place_query_ru?: string | null
          sort_order: number
          subtitle_en?: string | null
          subtitle_ru?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          image_alt_en?: string | null
          image_alt_ru?: string | null
          image_url?: string
          is_active?: boolean
          key?: string
          label_en?: string | null
          label_ru?: string
          link_category_id?: string | null
          link_max_hours?: number | null
          link_query?: string | null
          place_label_en?: string | null
          place_label_ru?: string | null
          place_query_en?: string | null
          place_query_ru?: string | null
          sort_order?: number
          subtitle_en?: string | null
          subtitle_ru?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "home_hero_slides_link_category_id_fkey"
            columns: ["link_category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      hotel_applications: {
        Row: {
          about: string
          created_at: string
          id: string
          kind: string
          lang: string
          name: string
          photos: string[]
          place: string
          region_id: string | null
          reject_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          updated_at: string
          user_id: string
          whatsapp: string
        }
        ComputedFields: never
        Insert: {
          about: string
          created_at?: string
          id?: string
          kind: string
          lang?: string
          name: string
          photos: string[]
          place: string
          region_id?: string | null
          reject_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
          user_id: string
          whatsapp: string
        }
        Update: {
          about?: string
          created_at?: string
          id?: string
          kind?: string
          lang?: string
          name?: string
          photos?: string[]
          place?: string
          region_id?: string | null
          reject_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
          user_id?: string
          whatsapp?: string
        }
        Relationships: [
          {
            foreignKeyName: "hotel_applications_region_id_fkey"
            columns: ["region_id"]
            isOneToOne: false
            referencedRelation: "regions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotel_applications_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotel_applications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hotel_hosts: {
        Row: {
          blocked_off: boolean
          created_at: string
          id: string
          is_active: boolean
          name: string
          region_id: string | null
          updated_at: string
          user_id: string | null
          whatsapp: string | null
          _hotel_host_reachable: boolean | null
          _hotel_needs_staff: boolean | null
        }
        ComputedFields: "_hotel_host_reachable" | "_hotel_needs_staff"
        Insert: {
          blocked_off?: boolean
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          region_id?: string | null
          updated_at?: string
          user_id?: string | null
          whatsapp?: string | null
        }
        Update: {
          blocked_off?: boolean
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          region_id?: string | null
          updated_at?: string
          user_id?: string | null
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hotel_hosts_region_id_fkey"
            columns: ["region_id"]
            isOneToOne: false
            referencedRelation: "regions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotel_hosts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hotel_requests: {
        Row: {
          cancelled_by: string | null
          check_in: string
          check_out: string
          comment: string | null
          created_at: string
          guests: number
          host_message: string | null
          hotel_id: string
          hotel_title: string
          id: string
          lang: string
          meals: string
          name: string
          night_prices: number[]
          nights: number
          phone: string
          price_basis: string
          quantity: number
          reminded_at: string | null
          status: string
          status_at: string | null
          total: number
          unit_id: string
          unit_title: string
          user_id: string | null
          _hotel_guest_stayed: boolean | null
        }
        ComputedFields: "_hotel_guest_stayed"
        Insert: {
          cancelled_by?: string | null
          check_in: string
          check_out: string
          comment?: string | null
          created_at?: string
          guests: number
          host_message?: string | null
          hotel_id: string
          hotel_title: string
          id?: string
          lang?: string
          meals: string
          name: string
          night_prices: number[]
          nights: number
          phone: string
          price_basis: string
          quantity: number
          reminded_at?: string | null
          status?: string
          status_at?: string | null
          total: number
          unit_id: string
          unit_title: string
          user_id?: string | null
        }
        Update: {
          cancelled_by?: string | null
          check_in?: string
          check_out?: string
          comment?: string | null
          created_at?: string
          guests?: number
          host_message?: string | null
          hotel_id?: string
          hotel_title?: string
          id?: string
          lang?: string
          meals?: string
          name?: string
          night_prices?: number[]
          nights?: number
          phone?: string
          price_basis?: string
          quantity?: number
          reminded_at?: string | null
          status?: string
          status_at?: string | null
          total?: number
          unit_id?: string
          unit_title?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hotel_requests_hotel_id_fkey"
            columns: ["hotel_id"]
            isOneToOne: false
            referencedRelation: "hotels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotel_requests_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "hotel_units"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotel_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hotel_review_reports: {
        Row: {
          comment: string | null
          created_at: string
          id: string
          reason: string
          reporter_id: string
          resolved_at: string | null
          resolved_by: string | null
          review_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          id?: string
          reason: string
          reporter_id: string
          resolved_at?: string | null
          resolved_by?: string | null
          review_id: string
          status?: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          id?: string
          reason?: string
          reporter_id?: string
          resolved_at?: string | null
          resolved_by?: string | null
          review_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "hotel_review_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotel_review_reports_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotel_review_reports_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: false
            referencedRelation: "hotel_reviews"
            referencedColumns: ["id"]
          },
        ]
      }
      hotel_reviews: {
        Row: {
          created_at: string
          hotel_id: string
          id: string
          lang: string
          rating: number
          replied_at: string | null
          reply: string | null
          request_id: string
          status: string
          text: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          hotel_id: string
          id?: string
          lang?: string
          rating: number
          replied_at?: string | null
          reply?: string | null
          request_id: string
          status?: string
          text?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          hotel_id?: string
          id?: string
          lang?: string
          rating?: number
          replied_at?: string | null
          reply?: string | null
          request_id?: string
          status?: string
          text?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hotel_reviews_hotel_id_fkey"
            columns: ["hotel_id"]
            isOneToOne: false
            referencedRelation: "hotels"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotel_reviews_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: true
            referencedRelation: "hotel_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotel_reviews_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hotel_unit_blocks: {
        Row: {
          day: string
          quantity: number
          unit_id: string
        }
        ComputedFields: never
        Insert: {
          day: string
          quantity: number
          unit_id: string
        }
        Update: {
          day?: string
          quantity?: number
          unit_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "hotel_unit_blocks_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "hotel_units"
            referencedColumns: ["id"]
          },
        ]
      }
      hotel_unit_prices: {
        Row: {
          created_at: string
          ends_on: string
          id: string
          price: number
          starts_on: string
          unit_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          ends_on: string
          id?: string
          price: number
          starts_on: string
          unit_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          ends_on?: string
          id?: string
          price?: number
          starts_on?: string
          unit_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hotel_unit_prices_unit_id_fkey"
            columns: ["unit_id"]
            isOneToOne: false
            referencedRelation: "hotel_units"
            referencedColumns: ["id"]
          },
        ]
      }
      hotel_units: {
        Row: {
          amenities: string[]
          created_at: string
          description: string | null
          description_en: string | null
          description_ky: string | null
          hotel_id: string
          id: string
          is_active: boolean
          kind: string
          max_guests: number
          meals: string
          min_nights: number
          photos: string[]
          price: number
          price_basis: string
          quantity: number
          sort_order: number
          title: string
          title_en: string | null
          title_ky: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amenities?: string[]
          created_at?: string
          description?: string | null
          description_en?: string | null
          description_ky?: string | null
          hotel_id: string
          id?: string
          is_active?: boolean
          kind: string
          max_guests: number
          meals?: string
          min_nights?: number
          photos?: string[]
          price: number
          price_basis?: string
          quantity: number
          sort_order?: number
          title: string
          title_en?: string | null
          title_ky?: string | null
          updated_at?: string
        }
        Update: {
          amenities?: string[]
          created_at?: string
          description?: string | null
          description_en?: string | null
          description_ky?: string | null
          hotel_id?: string
          id?: string
          is_active?: boolean
          kind?: string
          max_guests?: number
          meals?: string
          min_nights?: number
          photos?: string[]
          price?: number
          price_basis?: string
          quantity?: number
          sort_order?: number
          title?: string
          title_en?: string | null
          title_ky?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hotel_units_hotel_id_fkey"
            columns: ["hotel_id"]
            isOneToOne: false
            referencedRelation: "hotels"
            referencedColumns: ["id"]
          },
        ]
      }
      hotels: {
        Row: {
          address: string | null
          amenities: string[]
          check_in_time: string
          check_out_time: string
          created_at: string
          description: string
          description_en: string | null
          description_ky: string | null
          edited_after_review: boolean
          host_id: string
          id: string
          is_active: boolean
          is_sample: boolean
          kids_ok: boolean
          kind: string
          lat: number | null
          lng: number | null
          location_id: string | null
          pets_ok: boolean
          photos: string[]
          place: string | null
          published_at: string | null
          rating_avg: number
          rating_count: number
          region_id: string
          reject_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          rules: string | null
          season_months: number[]
          slug: string
          sort_order: number
          status: string
          submitted_at: string | null
          title: string
          title_en: string | null
          title_ky: string | null
          updated_at: string
          whatsapp: string | null
          _hotel_assert_ready: undefined | null
          _hotel_langs: string[] | null
          _hotel_visible: boolean | null
        }
        ComputedFields:
          | "_hotel_assert_ready"
          | "_hotel_langs"
          | "_hotel_visible"
        Insert: {
          address?: string | null
          amenities?: string[]
          check_in_time?: string
          check_out_time?: string
          created_at?: string
          description?: string
          description_en?: string | null
          description_ky?: string | null
          edited_after_review?: boolean
          host_id: string
          id?: string
          is_active?: boolean
          is_sample?: boolean
          kids_ok?: boolean
          kind: string
          lat?: number | null
          lng?: number | null
          location_id?: string | null
          pets_ok?: boolean
          photos?: string[]
          place?: string | null
          published_at?: string | null
          rating_avg?: number
          rating_count?: number
          region_id: string
          reject_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          rules?: string | null
          season_months?: number[]
          slug: string
          sort_order?: number
          status?: string
          submitted_at?: string | null
          title: string
          title_en?: string | null
          title_ky?: string | null
          updated_at?: string
          whatsapp?: string | null
        }
        Update: {
          address?: string | null
          amenities?: string[]
          check_in_time?: string
          check_out_time?: string
          created_at?: string
          description?: string
          description_en?: string | null
          description_ky?: string | null
          edited_after_review?: boolean
          host_id?: string
          id?: string
          is_active?: boolean
          is_sample?: boolean
          kids_ok?: boolean
          kind?: string
          lat?: number | null
          lng?: number | null
          location_id?: string | null
          pets_ok?: boolean
          photos?: string[]
          place?: string | null
          published_at?: string | null
          rating_avg?: number
          rating_count?: number
          region_id?: string
          reject_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          rules?: string | null
          season_months?: number[]
          slug?: string
          sort_order?: number
          status?: string
          submitted_at?: string | null
          title?: string
          title_en?: string | null
          title_ky?: string | null
          updated_at?: string
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "hotels_host_id_fkey"
            columns: ["host_id"]
            isOneToOne: false
            referencedRelation: "hotel_hosts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotels_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotels_region_id_fkey"
            columns: ["region_id"]
            isOneToOne: false
            referencedRelation: "regions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hotels_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      locations: {
        Row: {
          altitude: number | null
          created_at: string
          id: string
          lat: number | null
          lng: number | null
          name_en: string
          name_ru: string
          names: NonNullable<Json>
          region_id: string
          slug: string
          synonyms: string[]
        }
        ComputedFields: never
        Insert: {
          altitude?: number | null
          created_at?: string
          id?: string
          lat?: number | null
          lng?: number | null
          name_en: string
          name_ru: string
          names?: NonNullable<Json>
          region_id: string
          slug: string
          synonyms?: string[]
        }
        Update: {
          altitude?: number | null
          created_at?: string
          id?: string
          lat?: number | null
          lng?: number | null
          name_en?: string
          name_ru?: string
          names?: NonNullable<Json>
          region_id?: string
          slug?: string
          synonyms?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "locations_region_id_fkey"
            columns: ["region_id"]
            isOneToOne: false
            referencedRelation: "regions"
            referencedColumns: ["id"]
          },
        ]
      }
      ops_alert_state: {
        Row: {
          active: boolean
          announced: boolean
          last_sent_at: string | null
          last_value: Json | null
          rule: string
          since: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          announced?: boolean
          last_sent_at?: string | null
          last_value?: Json | null
          rule: string
          since?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          announced?: boolean
          last_sent_at?: string | null
          last_value?: Json | null
          rule?: string
          since?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      organizer_league_discounts: {
        Row: {
          created_at: string
          id: string
          min_league: string
          organizer_id: string
          percent: number
          tour_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          min_league: string
          organizer_id: string
          percent: number
          tour_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          min_league?: string
          organizer_id?: string
          percent?: number
          tour_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organizer_league_discounts_min_league_fkey"
            columns: ["min_league"]
            isOneToOne: false
            referencedRelation: "xp_leagues"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "organizer_league_discounts_organizer_id_fkey"
            columns: ["organizer_id"]
            isOneToOne: false
            referencedRelation: "organizer_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizer_league_discounts_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
        ]
      }
      organizer_profiles: {
        Row: {
          average_rating: number
          city: string | null
          completed_tours_count: number
          created_at: string
          description: string | null
          display_name: string
          facebook: string | null
          id: string
          instagram: string | null
          is_demo: boolean
          logo_url: string | null
          original_language: string
          phone: string | null
          public_whatsapp: string | null
          rating_1: number
          rating_2: number
          rating_3: number
          rating_4: number
          rating_5: number
          region_id: string | null
          slug: string
          subscription_plan: string
          telegram: string | null
          tiktok: string | null
          total_reviews: number
          type: string
          updated_at: string
          user_id: string
          website: string | null
          whatsapp: string | null
          whatsapp_public: boolean
        }
        ComputedFields: never
        Insert: {
          average_rating?: number
          city?: string | null
          completed_tours_count?: number
          created_at?: string
          description?: string | null
          display_name: string
          facebook?: string | null
          id?: string
          instagram?: string | null
          is_demo?: boolean
          logo_url?: string | null
          original_language?: string
          phone?: string | null
          public_whatsapp?: string | null
          rating_1?: number
          rating_2?: number
          rating_3?: number
          rating_4?: number
          rating_5?: number
          region_id?: string | null
          slug: string
          subscription_plan?: string
          telegram?: string | null
          tiktok?: string | null
          total_reviews?: number
          type?: string
          updated_at?: string
          user_id: string
          website?: string | null
          whatsapp?: string | null
          whatsapp_public?: boolean
        }
        Update: {
          average_rating?: number
          city?: string | null
          completed_tours_count?: number
          created_at?: string
          description?: string | null
          display_name?: string
          facebook?: string | null
          id?: string
          instagram?: string | null
          is_demo?: boolean
          logo_url?: string | null
          original_language?: string
          phone?: string | null
          public_whatsapp?: string | null
          rating_1?: number
          rating_2?: number
          rating_3?: number
          rating_4?: number
          rating_5?: number
          region_id?: string | null
          slug?: string
          subscription_plan?: string
          telegram?: string | null
          tiktok?: string | null
          total_reviews?: number
          type?: string
          updated_at?: string
          user_id?: string
          website?: string | null
          whatsapp?: string | null
          whatsapp_public?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "organizer_profiles_region_id_fkey"
            columns: ["region_id"]
            isOneToOne: false
            referencedRelation: "regions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organizer_profiles_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      organizer_reply_template_starts: {
        Row: {
          organizer_id: string
          started_at: string
        }
        ComputedFields: never
        Insert: {
          organizer_id: string
          started_at?: string
        }
        Update: {
          organizer_id?: string
          started_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organizer_reply_template_starts_organizer_id_fkey"
            columns: ["organizer_id"]
            isOneToOne: true
            referencedRelation: "organizer_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      organizer_reply_templates: {
        Row: {
          body: string
          created_at: string
          id: string
          lang: string
          organizer_id: string
          position: number
          title: string
        }
        ComputedFields: never
        Insert: {
          body: string
          created_at?: string
          id?: string
          lang?: string
          organizer_id: string
          position?: number
          title: string
        }
        Update: {
          body?: string
          created_at?: string
          id?: string
          lang?: string
          organizer_id?: string
          position?: number
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "organizer_reply_templates_organizer_id_fkey"
            columns: ["organizer_id"]
            isOneToOne: false
            referencedRelation: "organizer_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      organizer_translations: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_demo: boolean
          lang: string
          organizer_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_demo?: boolean
          lang: string
          organizer_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_demo?: boolean
          lang?: string
          organizer_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organizer_translations_organizer_id_fkey"
            columns: ["organizer_id"]
            isOneToOne: false
            referencedRelation: "organizer_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      partner_requests: {
        Row: {
          attachments: NonNullable<Json>
          company: string
          contact_name: string
          created_at: string
          email: string
          handled_at: string | null
          handled_by: string | null
          id: string
          kind: string
          lang: string
          message: string
          phone: string | null
          staff_note: string | null
          status: string
          updated_at: string
          user_id: string | null
          website: string | null
        }
        ComputedFields: never
        Insert: {
          attachments?: NonNullable<Json>
          company: string
          contact_name: string
          created_at?: string
          email: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          kind: string
          lang?: string
          message: string
          phone?: string | null
          staff_note?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
          website?: string | null
        }
        Update: {
          attachments?: NonNullable<Json>
          company?: string
          contact_name?: string
          created_at?: string
          email?: string
          handled_at?: string | null
          handled_by?: string | null
          id?: string
          kind?: string
          lang?: string
          message?: string
          phone?: string | null
          staff_note?: string | null
          status?: string
          updated_at?: string
          user_id?: string | null
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "partner_requests_handled_by_fkey"
            columns: ["handled_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "partner_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      partners: {
        Row: {
          created_at: string
          description_en: string | null
          description_ky: string | null
          description_ru: string | null
          highlight: string
          id: string
          instagram_url: string | null
          is_active: boolean
          logo_url: string
          name: string
          slug: string
          sort_order: number
          telegram_url: string | null
          updated_at: string
          website_url: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description_en?: string | null
          description_ky?: string | null
          description_ru?: string | null
          highlight?: string
          id?: string
          instagram_url?: string | null
          is_active?: boolean
          logo_url: string
          name: string
          slug: string
          sort_order?: number
          telegram_url?: string | null
          updated_at?: string
          website_url?: string | null
        }
        Update: {
          created_at?: string
          description_en?: string | null
          description_ky?: string | null
          description_ru?: string | null
          highlight?: string
          id?: string
          instagram_url?: string | null
          is_active?: boolean
          logo_url?: string
          name?: string
          slug?: string
          sort_order?: number
          telegram_url?: string | null
          updated_at?: string
          website_url?: string | null
        }
        Relationships: []
      }
      profile_item_visibility: {
        Row: {
          kind: string
          ref_id: string
          updated_at: string
          user_id: string
          visibility: string
        }
        ComputedFields: never
        Insert: {
          kind: string
          ref_id: string
          updated_at?: string
          user_id: string
          visibility: string
        }
        Update: {
          kind?: string
          ref_id?: string
          updated_at?: string
          user_id?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_item_visibility_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_privacy: {
        Row: {
          achievements: string
          completed: string
          friends_list: string
          reviews: string
          upcoming: string
          updated_at: string
          user_id: string
          who_can_add: string
          wishlist: string
        }
        ComputedFields: never
        Insert: {
          achievements?: string
          completed?: string
          friends_list?: string
          reviews?: string
          upcoming?: string
          updated_at?: string
          user_id: string
          who_can_add?: string
          wishlist?: string
        }
        Update: {
          achievements?: string
          completed?: string
          friends_list?: string
          reviews?: string
          upcoming?: string
          updated_at?: string
          user_id?: string
          who_can_add?: string
          wishlist?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_privacy_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_reports: {
        Row: {
          comment: string | null
          created_at: string
          id: string
          reason: string
          reporter_id: string
          resolved_at: string | null
          resolved_by: string | null
          status: string
          target_id: string
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          id?: string
          reason: string
          reporter_id: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          target_id: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          id?: string
          reason?: string
          reporter_id?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          target_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "profile_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_reports_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profile_reports_target_id_fkey"
            columns: ["target_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          active_mode: string
          app_push_battle: boolean
          app_push_contests: boolean
          app_push_new_tours: boolean
          app_push_xp: boolean
          avatar_url: string | null
          bio: string | null
          can_edit_tours: boolean
          city: string | null
          contest_news_opt_in: boolean
          contests_banned_until: string | null
          cover: string
          created_at: string
          first_name: string | null
          id: string
          instagram_handle: string | null
          invited_by: string | null
          is_admin: boolean
          is_moderator: boolean
          last_name: string | null
          name: string | null
          notify_email: boolean
          notify_xp: boolean
          phone: string | null
          preferred_language: string
          profile_completed_at: string | null
          push_bookings: boolean
          push_chat: boolean
          push_trips: boolean
          social_onboarded_at: string | null
          status: string
          updated_at: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          active_mode?: string
          app_push_battle?: boolean
          app_push_contests?: boolean
          app_push_new_tours?: boolean
          app_push_xp?: boolean
          avatar_url?: string | null
          bio?: string | null
          can_edit_tours?: boolean
          city?: string | null
          contest_news_opt_in?: boolean
          contests_banned_until?: string | null
          cover?: string
          created_at?: string
          first_name?: string | null
          id: string
          instagram_handle?: string | null
          invited_by?: string | null
          is_admin?: boolean
          is_moderator?: boolean
          last_name?: string | null
          name?: string | null
          notify_email?: boolean
          notify_xp?: boolean
          phone?: string | null
          preferred_language?: string
          profile_completed_at?: string | null
          push_bookings?: boolean
          push_chat?: boolean
          push_trips?: boolean
          social_onboarded_at?: string | null
          status?: string
          updated_at?: string
          username?: string | null
        }
        Update: {
          active_mode?: string
          app_push_battle?: boolean
          app_push_contests?: boolean
          app_push_new_tours?: boolean
          app_push_xp?: boolean
          avatar_url?: string | null
          bio?: string | null
          can_edit_tours?: boolean
          city?: string | null
          contest_news_opt_in?: boolean
          contests_banned_until?: string | null
          cover?: string
          created_at?: string
          first_name?: string | null
          id?: string
          instagram_handle?: string | null
          invited_by?: string | null
          is_admin?: boolean
          is_moderator?: boolean
          last_name?: string | null
          name?: string | null
          notify_email?: boolean
          notify_xp?: boolean
          phone?: string | null
          preferred_language?: string
          profile_completed_at?: string | null
          push_bookings?: boolean
          push_chat?: boolean
          push_trips?: boolean
          social_onboarded_at?: string | null
          status?: string
          updated_at?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_invited_by_fkey"
            columns: ["invited_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      push_devices: {
        Row: {
          app_version: string | null
          created_at: string
          environment: string
          failures: number
          id: string
          lang: string
          last_ok_at: string | null
          last_seen_at: string
          platform: string
          token: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          app_version?: string | null
          created_at?: string
          environment?: string
          failures?: number
          id?: string
          lang?: string
          last_ok_at?: string | null
          last_seen_at?: string
          platform?: string
          token: string
          user_id: string
        }
        Update: {
          app_version?: string | null
          created_at?: string
          environment?: string
          failures?: number
          id?: string
          lang?: string
          last_ok_at?: string | null
          last_seen_at?: string
          platform?: string
          token?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_devices_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      push_notifications: {
        Row: {
          attempts: number
          created_at: string
          data: NonNullable<Json>
          dedupe_key: string
          failed_at: string | null
          id: string
          kind: string
          last_error: string | null
          locked_at: string | null
          sent_at: string | null
          status: string
          targets: string[]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          created_at?: string
          data?: NonNullable<Json>
          dedupe_key: string
          failed_at?: string | null
          id?: string
          kind: string
          last_error?: string | null
          locked_at?: string | null
          sent_at?: string | null
          status?: string
          targets?: string[]
          user_id: string
        }
        Update: {
          attempts?: number
          created_at?: string
          data?: NonNullable<Json>
          dedupe_key?: string
          failed_at?: string | null
          id?: string
          kind?: string
          last_error?: string | null
          locked_at?: string | null
          sent_at?: string | null
          status?: string
          targets?: string[]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      push_settings: {
        Row: {
          allowed_hosts: string[]
          apns_checked_at: string | null
          apns_configured: boolean | null
          apns_last_error: string | null
          apns_last_error_at: string | null
          apns_last_ok_at: string | null
          cron_secret: string
          fcm_checked_at: string | null
          fcm_configured: boolean | null
          fcm_last_error: string | null
          fcm_last_error_at: string | null
          fcm_last_ok_at: string | null
          function_url: string | null
          id: boolean
          last_run_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allowed_hosts?: string[]
          apns_checked_at?: string | null
          apns_configured?: boolean | null
          apns_last_error?: string | null
          apns_last_error_at?: string | null
          apns_last_ok_at?: string | null
          cron_secret?: string
          fcm_checked_at?: string | null
          fcm_configured?: boolean | null
          fcm_last_error?: string | null
          fcm_last_error_at?: string | null
          fcm_last_ok_at?: string | null
          function_url?: string | null
          id?: boolean
          last_run_at?: string | null
          updated_at?: string
        }
        Update: {
          allowed_hosts?: string[]
          apns_checked_at?: string | null
          apns_configured?: boolean | null
          apns_last_error?: string | null
          apns_last_error_at?: string | null
          apns_last_ok_at?: string | null
          cron_secret?: string
          fcm_checked_at?: string | null
          fcm_configured?: boolean | null
          fcm_last_error?: string | null
          fcm_last_error_at?: string | null
          fcm_last_ok_at?: string | null
          function_url?: string | null
          id?: boolean
          last_run_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          failures: number
          id: string
          lang: string
          last_ok_at: string | null
          p256dh: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          failures?: number
          id?: string
          lang?: string
          last_ok_at?: string | null
          p256dh: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          failures?: number
          id?: string
          lang?: string
          last_ok_at?: string | null
          p256dh?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      regions: {
        Row: {
          country_code: string
          created_at: string
          id: string
          name_en: string
          name_ru: string
          names: NonNullable<Json>
          slug: string
          synonyms: string[]
        }
        ComputedFields: never
        Insert: {
          country_code?: string
          created_at?: string
          id?: string
          name_en: string
          name_ru: string
          names?: NonNullable<Json>
          slug: string
          synonyms?: string[]
        }
        Update: {
          country_code?: string
          created_at?: string
          id?: string
          name_en?: string
          name_ru?: string
          names?: NonNullable<Json>
          slug?: string
          synonyms?: string[]
        }
        Relationships: []
      }
      review_reports: {
        Row: {
          comment: string | null
          created_at: string
          id: string
          reason: string
          reporter_id: string
          review_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          id?: string
          reason: string
          reporter_id: string
          review_id: string
          status?: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          id?: string
          reason?: string
          reporter_id?: string
          review_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "review_reports_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: false
            referencedRelation: "reviews"
            referencedColumns: ["id"]
          },
        ]
      }
      reviews: {
        Row: {
          booking_id: string
          created_at: string
          id: string
          is_demo: boolean
          language: string
          organizer_id: string
          organizer_replied_at: string | null
          organizer_reply: string | null
          rating: number
          status: string
          text: string | null
          tour_id: string
          tourist_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          booking_id: string
          created_at?: string
          id?: string
          is_demo?: boolean
          language?: string
          organizer_id: string
          organizer_replied_at?: string | null
          organizer_reply?: string | null
          rating: number
          status?: string
          text?: string | null
          tour_id: string
          tourist_id?: string | null
          updated_at?: string
        }
        Update: {
          booking_id?: string
          created_at?: string
          id?: string
          is_demo?: boolean
          language?: string
          organizer_id?: string
          organizer_replied_at?: string | null
          organizer_reply?: string | null
          rating?: number
          status?: string
          text?: string | null
          tour_id?: string
          tourist_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reviews_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_organizer_id_fkey"
            columns: ["organizer_id"]
            isOneToOne: false
            referencedRelation: "organizer_profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reviews_tourist_id_fkey"
            columns: ["tourist_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      share_preview: {
        Row: {
          description_en: string | null
          description_ky: string | null
          description_ru: string | null
          id: boolean
          image_alt_en: string | null
          image_alt_ky: string | null
          image_alt_ru: string | null
          image_url: string | null
          title_en: string | null
          title_ky: string | null
          title_ru: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          description_en?: string | null
          description_ky?: string | null
          description_ru?: string | null
          id?: boolean
          image_alt_en?: string | null
          image_alt_ky?: string | null
          image_alt_ru?: string | null
          image_url?: string | null
          title_en?: string | null
          title_ky?: string | null
          title_ru?: string | null
          updated_at?: string
        }
        Update: {
          description_en?: string | null
          description_ky?: string | null
          description_ru?: string | null
          id?: boolean
          image_alt_en?: string | null
          image_alt_ky?: string | null
          image_alt_ru?: string | null
          image_url?: string | null
          title_en?: string | null
          title_ky?: string | null
          title_ru?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      shop_categories: {
        Row: {
          created_at: string
          icon: string
          id: string
          is_active: boolean
          name_en: string | null
          name_ky: string | null
          name_ru: string
          slug: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          icon?: string
          id?: string
          is_active?: boolean
          name_en?: string | null
          name_ky?: string | null
          name_ru: string
          slug: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          icon?: string
          id?: string
          is_active?: boolean
          name_en?: string | null
          name_ky?: string | null
          name_ru?: string
          slug?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      shop_daily_stats: {
        Row: {
          day: string
          item_id: string
          requests: number
          views: number
          whatsapp: number
        }
        ComputedFields: never
        Insert: {
          day: string
          item_id: string
          requests?: number
          views?: number
          whatsapp?: number
        }
        Update: {
          day?: string
          item_id?: string
          requests?: number
          views?: number
          whatsapp?: number
        }
        Relationships: [
          {
            foreignKeyName: "shop_daily_stats_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "shop_items"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_items: {
        Row: {
          category_id: string
          created_at: string
          description_en: string | null
          description_ky: string | null
          description_ru: string | null
          edit_status: string | null
          id: string
          is_active: boolean
          match_words: string[]
          pack_items: string[]
          pending_edit: Json | null
          photos: string[]
          quantity: number | null
          reject_reason: string | null
          rent_blocked: boolean
          rent_deposit: number | null
          rent_deposit_saved: number | null
          rent_hidden: boolean
          rent_min_days: number
          rent_price_day: number | null
          rent_price_saved: number | null
          reviewed_at: string | null
          reviewed_by: string | null
          sale_price: number | null
          seller_id: string
          sizes: string[]
          slug: string
          sort_order: number
          status: string
          submitted_at: string | null
          title_en: string | null
          title_ky: string | null
          title_ru: string
          updated_at: string
          _shop_item_to_trash: undefined | null
          shop_item_all_photos: string[] | null
          shop_item_moderated: Json | null
        }
        ComputedFields:
          | "_shop_item_to_trash"
          | "shop_item_all_photos"
          | "shop_item_moderated"
        Insert: {
          category_id: string
          created_at?: string
          description_en?: string | null
          description_ky?: string | null
          description_ru?: string | null
          edit_status?: string | null
          id?: string
          is_active?: boolean
          match_words?: string[]
          pack_items?: string[]
          pending_edit?: Json | null
          photos?: string[]
          quantity?: number | null
          reject_reason?: string | null
          rent_blocked?: boolean
          rent_deposit?: number | null
          rent_deposit_saved?: number | null
          rent_hidden?: boolean
          rent_min_days?: number
          rent_price_day?: number | null
          rent_price_saved?: number | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          sale_price?: number | null
          seller_id: string
          sizes?: string[]
          slug: string
          sort_order?: number
          status?: string
          submitted_at?: string | null
          title_en?: string | null
          title_ky?: string | null
          title_ru: string
          updated_at?: string
        }
        Update: {
          category_id?: string
          created_at?: string
          description_en?: string | null
          description_ky?: string | null
          description_ru?: string | null
          edit_status?: string | null
          id?: string
          is_active?: boolean
          match_words?: string[]
          pack_items?: string[]
          pending_edit?: Json | null
          photos?: string[]
          quantity?: number | null
          reject_reason?: string | null
          rent_blocked?: boolean
          rent_deposit?: number | null
          rent_deposit_saved?: number | null
          rent_hidden?: boolean
          rent_min_days?: number
          rent_price_day?: number | null
          rent_price_saved?: number | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          sale_price?: number | null
          seller_id?: string
          sizes?: string[]
          slug?: string
          sort_order?: number
          status?: string
          submitted_at?: string | null
          title_en?: string | null
          title_ky?: string | null
          title_ru?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_items_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "shop_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_items_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_items_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "shop_sellers"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_requests: {
        Row: {
          comment: string | null
          created_at: string
          date_from: string | null
          date_to: string | null
          deposit: number | null
          id: string
          item_id: string | null
          item_title: string
          lang: string
          mode: string
          name: string
          phone: string
          price: number
          quantity: number
          seller_id: string
          seller_note: string | null
          size: string | null
          status: string
          status_at: string | null
          total: number
          tour_id: string | null
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          date_from?: string | null
          date_to?: string | null
          deposit?: number | null
          id?: string
          item_id?: string | null
          item_title: string
          lang?: string
          mode: string
          name: string
          phone: string
          price: number
          quantity?: number
          seller_id: string
          seller_note?: string | null
          size?: string | null
          status?: string
          status_at?: string | null
          total: number
          tour_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          comment?: string | null
          created_at?: string
          date_from?: string | null
          date_to?: string | null
          deposit?: number | null
          id?: string
          item_id?: string | null
          item_title?: string
          lang?: string
          mode?: string
          name?: string
          phone?: string
          price?: number
          quantity?: number
          seller_id?: string
          seller_note?: string | null
          size?: string | null
          status?: string
          status_at?: string | null
          total?: number
          tour_id?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shop_requests_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "shop_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_requests_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "shop_sellers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_requests_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_review_reports: {
        Row: {
          comment: string | null
          created_at: string
          id: string
          reason: string
          reporter_id: string
          resolved_at: string | null
          resolved_by: string | null
          review_id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          comment?: string | null
          created_at?: string
          id?: string
          reason: string
          reporter_id: string
          resolved_at?: string | null
          resolved_by?: string | null
          review_id: string
          status?: string
        }
        Update: {
          comment?: string | null
          created_at?: string
          id?: string
          reason?: string
          reporter_id?: string
          resolved_at?: string | null
          resolved_by?: string | null
          review_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_review_reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_review_reports_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_review_reports_review_id_fkey"
            columns: ["review_id"]
            isOneToOne: false
            referencedRelation: "shop_reviews"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_reviews: {
        Row: {
          created_at: string
          id: string
          item_title: string
          lang: string
          rating: number
          replied_at: string | null
          reply: string | null
          request_id: string
          seller_id: string
          status: string
          text: string | null
          updated_at: string
          user_id: string | null
          shop_review_json: Json | null
        }
        ComputedFields: "shop_review_json"
        Insert: {
          created_at?: string
          id?: string
          item_title: string
          lang?: string
          rating: number
          replied_at?: string | null
          reply?: string | null
          request_id: string
          seller_id: string
          status?: string
          text?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          item_title?: string
          lang?: string
          rating?: number
          replied_at?: string | null
          reply?: string | null
          request_id?: string
          seller_id?: string
          status?: string
          text?: string | null
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shop_reviews_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: true
            referencedRelation: "shop_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_reviews_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "shop_sellers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_reviews_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_seller_applications: {
        Row: {
          about: string
          address: string
          city: string
          created_at: string
          document_path: string | null
          hours: string
          id: string
          kind: string
          lang: string
          name: string
          reject_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          seller_id: string | null
          status: string
          updated_at: string
          user_id: string
          whatsapp: string
        }
        ComputedFields: never
        Insert: {
          about: string
          address: string
          city: string
          created_at?: string
          document_path?: string | null
          hours: string
          id?: string
          kind: string
          lang?: string
          name: string
          reject_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          seller_id?: string | null
          status?: string
          updated_at?: string
          user_id: string
          whatsapp: string
        }
        Update: {
          about?: string
          address?: string
          city?: string
          created_at?: string
          document_path?: string | null
          hours?: string
          id?: string
          kind?: string
          lang?: string
          name?: string
          reject_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          seller_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string
          whatsapp?: string
        }
        Relationships: [
          {
            foreignKeyName: "shop_seller_applications_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_seller_applications_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "shop_sellers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_seller_applications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_sellers: {
        Row: {
          address: string | null
          blocked_off: boolean
          city: string | null
          created_at: string
          deleted_at: string | null
          deleted_reason: string | null
          description_en: string | null
          description_ky: string | null
          description_ru: string | null
          hours: string | null
          id: string
          is_active: boolean
          is_sample: boolean
          kind: string
          logo_url: string | null
          name: string
          partner_id: string | null
          phone: string | null
          purged_at: string | null
          rating_avg: number
          rating_count: number
          region_id: string | null
          rent_allowed: boolean
          slug: string
          sort_order: number
          telegram_chat_id: number | null
          updated_at: string
          user_id: string | null
          whatsapp: string | null
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          blocked_off?: boolean
          city?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_reason?: string | null
          description_en?: string | null
          description_ky?: string | null
          description_ru?: string | null
          hours?: string | null
          id?: string
          is_active?: boolean
          is_sample?: boolean
          kind?: string
          logo_url?: string | null
          name: string
          partner_id?: string | null
          phone?: string | null
          purged_at?: string | null
          rating_avg?: number
          rating_count?: number
          region_id?: string | null
          rent_allowed?: boolean
          slug: string
          sort_order?: number
          telegram_chat_id?: number | null
          updated_at?: string
          user_id?: string | null
          whatsapp?: string | null
        }
        Update: {
          address?: string | null
          blocked_off?: boolean
          city?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_reason?: string | null
          description_en?: string | null
          description_ky?: string | null
          description_ru?: string | null
          hours?: string | null
          id?: string
          is_active?: boolean
          is_sample?: boolean
          kind?: string
          logo_url?: string | null
          name?: string
          partner_id?: string | null
          phone?: string | null
          purged_at?: string | null
          rating_avg?: number
          rating_count?: number
          region_id?: string | null
          rent_allowed?: boolean
          slug?: string
          sort_order?: number
          telegram_chat_id?: number | null
          updated_at?: string
          user_id?: string | null
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "shop_sellers_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_sellers_region_id_fkey"
            columns: ["region_id"]
            isOneToOne: false
            referencedRelation: "regions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shop_sellers_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      shop_stat_hits: {
        Row: {
          day: string
          item_id: string
          kind: string
          visitor: string
        }
        ComputedFields: never
        Insert: {
          day: string
          item_id: string
          kind: string
          visitor: string
        }
        Update: {
          day?: string
          item_id?: string
          kind?: string
          visitor?: string
        }
        Relationships: []
      }
      site_flags: {
        Row: {
          audience: string
          is_on: boolean
          key: string
          langs: string[] | null
          percent: number | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: string
          is_on?: boolean
          key: string
          langs?: string[] | null
          percent?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          audience?: string
          is_on?: boolean
          key?: string
          langs?: string[] | null
          percent?: number | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "site_flags_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      site_hero_media: {
        Row: {
          alt_en: string | null
          alt_ru: string | null
          created_at: string
          created_by: string | null
          focal_x: number
          focal_y: number
          id: string
          image_url: string | null
          is_active: boolean
          is_demo: boolean
          kind: string
          mobile_image_url: string | null
          place_href: string | null
          place_label_en: string | null
          place_label_ru: string | null
          poster_url: string | null
          video_mp4_url: string | null
          video_webm_url: string | null
        }
        ComputedFields: never
        Insert: {
          alt_en?: string | null
          alt_ru?: string | null
          created_at?: string
          created_by?: string | null
          focal_x?: number
          focal_y?: number
          id?: string
          image_url?: string | null
          is_active?: boolean
          is_demo?: boolean
          kind: string
          mobile_image_url?: string | null
          place_href?: string | null
          place_label_en?: string | null
          place_label_ru?: string | null
          poster_url?: string | null
          video_mp4_url?: string | null
          video_webm_url?: string | null
        }
        Update: {
          alt_en?: string | null
          alt_ru?: string | null
          created_at?: string
          created_by?: string | null
          focal_x?: number
          focal_y?: number
          id?: string
          image_url?: string | null
          is_active?: boolean
          is_demo?: boolean
          kind?: string
          mobile_image_url?: string | null
          place_href?: string | null
          place_label_en?: string | null
          place_label_ru?: string | null
          poster_url?: string | null
          video_mp4_url?: string | null
          video_webm_url?: string | null
        }
        Relationships: []
      }
      site_live_signal: {
        Row: {
          changed_at: string
          id: number
          source: string | null
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          id?: number
          source?: string | null
        }
        Update: {
          changed_at?: string
          id?: number
          source?: string | null
        }
        Relationships: []
      }
      social_events: {
        Row: {
          actor_id: string
          created_at: string
          data: NonNullable<Json>
          day: string | null
          id: string
          kind: string
          ref_id: string | null
          tour_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id: string
          created_at?: string
          data?: NonNullable<Json>
          day?: string | null
          id?: string
          kind: string
          ref_id?: string | null
          tour_id?: string | null
        }
        Update: {
          actor_id?: string
          created_at?: string
          data?: NonNullable<Json>
          day?: string | null
          id?: string
          kind?: string
          ref_id?: string | null
          tour_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "social_events_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_events_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
        ]
      }
      social_notifications: {
        Row: {
          actor_id: string | null
          created_at: string
          data: NonNullable<Json>
          id: string
          kind: string
          read_at: string | null
          recipient_id: string
          tour_id: string | null
          trip_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          kind: string
          read_at?: string | null
          recipient_id: string
          tour_id?: string | null
          trip_id?: string | null
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          data?: NonNullable<Json>
          id?: string
          kind?: string
          read_at?: string | null
          recipient_id?: string
          tour_id?: string | null
          trip_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "social_notifications_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_notifications_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_notifications_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "social_notifications_trip_id_fkey"
            columns: ["trip_id"]
            isOneToOne: false
            referencedRelation: "group_trips"
            referencedColumns: ["id"]
          },
        ]
      }
      social_rate_log: {
        Row: {
          action: string
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          created_at?: string
          user_id: string
        }
        Update: {
          action?: string
          created_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "social_rate_log_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      storage_purge: {
        Row: {
          attempts: number
          bucket: string
          created_at: string
          id: number
          next_attempt_at: string
          path: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          bucket: string
          created_at?: string
          id?: never
          next_attempt_at?: string
          path: string
        }
        Update: {
          attempts?: number
          bucket?: string
          created_at?: string
          id?: never
          next_attempt_at?: string
          path?: string
        }
        Relationships: []
      }
      team_chats: {
        Row: {
          created_at: string
          last_message_at: string | null
          team_read_at: string | null
          team_read_by: string | null
          user_id: string
          user_read_at: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          last_message_at?: string | null
          team_read_at?: string | null
          team_read_by?: string | null
          user_id: string
          user_read_at?: string | null
        }
        Update: {
          created_at?: string
          last_message_at?: string | null
          team_read_at?: string | null
          team_read_by?: string | null
          user_id?: string
          user_read_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "team_chats_team_read_by_fkey"
            columns: ["team_read_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_chats_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      team_messages: {
        Row: {
          author_id: string | null
          body: string
          created_at: string
          from_team: boolean
          id: string
          user_id: string
          _team_inbox_notify: undefined | null
          _team_message_notify: undefined | null
        }
        ComputedFields: "_team_inbox_notify" | "_team_message_notify"
        Insert: {
          author_id?: string | null
          body: string
          created_at?: string
          from_team: boolean
          id?: string
          user_id: string
        }
        Update: {
          author_id?: string | null
          body?: string
          created_at?: string
          from_team?: boolean
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_messages_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "team_messages_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "team_chats"
            referencedColumns: ["user_id"]
          },
        ]
      }
      telegram_accounts: {
        Row: {
          bot_blocked_at: string | null
          bot_can_message: boolean
          chat_id: number | null
          first_name: string | null
          last_name: string | null
          linked_at: string
          notify_bookings: boolean
          notify_ops: boolean
          notify_social: boolean
          phone: string | null
          photo_url: string | null
          telegram_id: number
          telegram_username: string | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          bot_blocked_at?: string | null
          bot_can_message?: boolean
          chat_id?: number | null
          first_name?: string | null
          last_name?: string | null
          linked_at?: string
          notify_bookings?: boolean
          notify_ops?: boolean
          notify_social?: boolean
          phone?: string | null
          photo_url?: string | null
          telegram_id: number
          telegram_username?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          bot_blocked_at?: string | null
          bot_can_message?: boolean
          chat_id?: number | null
          first_name?: string | null
          last_name?: string | null
          linked_at?: string
          notify_bookings?: boolean
          notify_ops?: boolean
          notify_social?: boolean
          phone?: string | null
          photo_url?: string | null
          telegram_id?: number
          telegram_username?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "telegram_accounts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_auth_requests: {
        Row: {
          code_verifier: string
          created_at: string
          intent: NonNullable<Json>
          link_user_id: string | null
          mode: string
          nonce: string
          state: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          code_verifier: string
          created_at?: string
          intent?: NonNullable<Json>
          link_user_id?: string | null
          mode?: string
          nonce: string
          state: string
          used_at?: string | null
        }
        Update: {
          code_verifier?: string
          created_at?: string
          intent?: NonNullable<Json>
          link_user_id?: string | null
          mode?: string
          nonce?: string
          state?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "telegram_auth_requests_link_user_id_fkey"
            columns: ["link_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_chat_notifications: {
        Row: {
          attempts: number
          booking_id: string | null
          chat_id: number
          created_at: string
          data: NonNullable<Json>
          dedupe_key: string
          failed_at: string | null
          id: string
          kind: string
          lang: string
          last_error: string | null
          locked_at: string | null
          sent_at: string | null
          status: string
          telegram_message_id: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          booking_id?: string | null
          chat_id: number
          created_at?: string
          data?: NonNullable<Json>
          dedupe_key: string
          failed_at?: string | null
          id?: string
          kind: string
          lang?: string
          last_error?: string | null
          locked_at?: string | null
          sent_at?: string | null
          status?: string
          telegram_message_id?: number | null
          user_id?: string | null
        }
        Update: {
          attempts?: number
          booking_id?: string | null
          chat_id?: number
          created_at?: string
          data?: NonNullable<Json>
          dedupe_key?: string
          failed_at?: string | null
          id?: string
          kind?: string
          lang?: string
          last_error?: string | null
          locked_at?: string | null
          sent_at?: string | null
          status?: string
          telegram_message_id?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "telegram_chat_notifications_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "telegram_chat_notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_link_tokens: {
        Row: {
          created_at: string
          token: string
          used_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          token: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          token?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "telegram_link_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_notifications: {
        Row: {
          attempts: number
          booking_id: string | null
          chat_id: number
          created_at: string
          data: NonNullable<Json>
          dedupe_key: string
          failed_at: string | null
          id: string
          kind: string
          lang: string
          last_error: string | null
          locked_at: string | null
          sent_at: string | null
          status: string
          telegram_message_id: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          booking_id?: string | null
          chat_id: number
          created_at?: string
          data?: NonNullable<Json>
          dedupe_key: string
          failed_at?: string | null
          id?: string
          kind: string
          lang?: string
          last_error?: string | null
          locked_at?: string | null
          sent_at?: string | null
          status?: string
          telegram_message_id?: number | null
          user_id?: string | null
        }
        Update: {
          attempts?: number
          booking_id?: string | null
          chat_id?: number
          created_at?: string
          data?: NonNullable<Json>
          dedupe_key?: string
          failed_at?: string | null
          id?: string
          kind?: string
          lang?: string
          last_error?: string | null
          locked_at?: string | null
          sent_at?: string | null
          status?: string
          telegram_message_id?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "telegram_notifications_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "telegram_notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_pending_actions: {
        Row: {
          action: string
          booking_id: string
          chat_id: number
          created_at: string
          prompt_message_id: number | null
          telegram_id: number
        }
        ComputedFields: never
        Insert: {
          action: string
          booking_id: string
          chat_id: number
          created_at?: string
          prompt_message_id?: number | null
          telegram_id: number
        }
        Update: {
          action?: string
          booking_id?: string
          chat_id?: number
          created_at?: string
          prompt_message_id?: number | null
          telegram_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "telegram_pending_actions_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: false
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_settings: {
        Row: {
          bot_username: string | null
          cron_secret: string
          function_url: string | null
          id: boolean
          last_run_at: string | null
          site_url: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bot_username?: string | null
          cron_secret?: string
          function_url?: string | null
          id?: boolean
          last_run_at?: string | null
          site_url?: string
          updated_at?: string
        }
        Update: {
          bot_username?: string | null
          cron_secret?: string
          function_url?: string | null
          id?: boolean
          last_run_at?: string | null
          site_url?: string
          updated_at?: string
        }
        Relationships: []
      }
      telegram_shop_notifications: {
        Row: {
          attempts: number
          chat_id: number
          created_at: string
          data: NonNullable<Json>
          dedupe_key: string
          failed_at: string | null
          id: string
          kind: string
          lang: string
          last_error: string | null
          locked_at: string | null
          request_id: string | null
          sent_at: string | null
          status: string
          telegram_message_id: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          chat_id: number
          created_at?: string
          data?: NonNullable<Json>
          dedupe_key: string
          failed_at?: string | null
          id?: string
          kind: string
          lang?: string
          last_error?: string | null
          locked_at?: string | null
          request_id?: string | null
          sent_at?: string | null
          status?: string
          telegram_message_id?: number | null
          user_id?: string | null
        }
        Update: {
          attempts?: number
          chat_id?: number
          created_at?: string
          data?: NonNullable<Json>
          dedupe_key?: string
          failed_at?: string | null
          id?: string
          kind?: string
          lang?: string
          last_error?: string | null
          locked_at?: string | null
          request_id?: string | null
          sent_at?: string | null
          status?: string
          telegram_message_id?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "telegram_shop_notifications_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "shop_requests"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "telegram_shop_notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_social_notifications: {
        Row: {
          attempts: number
          chat_id: number
          created_at: string
          data: NonNullable<Json>
          dedupe_key: string
          failed_at: string | null
          id: string
          kind: string
          lang: string
          last_error: string | null
          locked_at: string | null
          sent_at: string | null
          status: string
          telegram_message_id: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          chat_id: number
          created_at?: string
          data?: NonNullable<Json>
          dedupe_key: string
          failed_at?: string | null
          id?: string
          kind: string
          lang?: string
          last_error?: string | null
          locked_at?: string | null
          sent_at?: string | null
          status?: string
          telegram_message_id?: number | null
          user_id?: string | null
        }
        Update: {
          attempts?: number
          chat_id?: number
          created_at?: string
          data?: NonNullable<Json>
          dedupe_key?: string
          failed_at?: string | null
          id?: string
          kind?: string
          lang?: string
          last_error?: string | null
          locked_at?: string | null
          sent_at?: string | null
          status?: string
          telegram_message_id?: number | null
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "telegram_social_notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_activities: {
        Row: {
          activity_id: string
          tour_id: string
        }
        ComputedFields: never
        Insert: {
          activity_id: string
          tour_id: string
        }
        Update: {
          activity_id?: string
          tour_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tour_activities_activity_id_fkey"
            columns: ["activity_id"]
            isOneToOne: false
            referencedRelation: "travel_activities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tour_activities_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_categories: {
        Row: {
          category_id: string
          created_at: string
          tour_id: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          created_at?: string
          tour_id: string
        }
        Update: {
          category_id?: string
          created_at?: string
          tour_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tour_categories_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tour_categories_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_collections: {
        Row: {
          activities: string[]
          all_inclusive: boolean
          continents: string[]
          countries: string[]
          created_at: string
          emoji: string | null
          flight: boolean
          id: string
          is_active: boolean
          name_en: string
          name_ru: string
          names: NonNullable<Json>
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          activities?: string[]
          all_inclusive?: boolean
          continents?: string[]
          countries?: string[]
          created_at?: string
          emoji?: string | null
          flight?: boolean
          id?: string
          is_active?: boolean
          name_en?: string
          name_ru: string
          names?: NonNullable<Json>
          sort_order?: number
          updated_at?: string
        }
        Update: {
          activities?: string[]
          all_inclusive?: boolean
          continents?: string[]
          countries?: string[]
          created_at?: string
          emoji?: string | null
          flight?: boolean
          id?: string
          is_active?: boolean
          name_en?: string
          name_ru?: string
          names?: NonNullable<Json>
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      tour_daily_stats: {
        Row: {
          clicks: number
          day: string
          tour_id: string
          views: number
          whatsapp: number
        }
        ComputedFields: never
        Insert: {
          clicks?: number
          day: string
          tour_id: string
          views?: number
          whatsapp?: number
        }
        Update: {
          clicks?: number
          day?: string
          tour_id?: string
          views?: number
          whatsapp?: number
        }
        Relationships: [
          {
            foreignKeyName: "tour_daily_stats_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_day_translations: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_demo: boolean
          lang: string
          title: string | null
          tour_day_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_demo?: boolean
          lang: string
          title?: string | null
          tour_day_id: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_demo?: boolean
          lang?: string
          title?: string | null
          tour_day_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tour_day_translations_tour_day_id_fkey"
            columns: ["tour_day_id"]
            isOneToOne: false
            referencedRelation: "tour_days"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_days: {
        Row: {
          created_at: string
          day_number: number
          description: string | null
          id: string
          is_demo: boolean
          title: string | null
          tour_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          day_number: number
          description?: string | null
          id?: string
          is_demo?: boolean
          title?: string | null
          tour_id: string
        }
        Update: {
          created_at?: string
          day_number?: number
          description?: string | null
          id?: string
          is_demo?: boolean
          title?: string | null
          tour_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tour_days_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_departures: {
        Row: {
          cancel_reason: string | null
          created_at: string
          id: string
          seats: number
          starts_on: string
          status: string
          tour_id: string
          updated_at: string
          _departure_visible: boolean | null
        }
        ComputedFields: "_departure_visible"
        Insert: {
          cancel_reason?: string | null
          created_at?: string
          id?: string
          seats: number
          starts_on: string
          status?: string
          tour_id: string
          updated_at?: string
        }
        Update: {
          cancel_reason?: string | null
          created_at?: string
          id?: string
          seats?: number
          starts_on?: string
          status?: string
          tour_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tour_departures_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_likes: {
        Row: {
          created_at: string
          tour_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          tour_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          tour_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tour_likes_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tour_likes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_locations: {
        Row: {
          created_at: string
          location_id: string
          tour_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          location_id: string
          tour_id: string
        }
        Update: {
          created_at?: string
          location_id?: string
          tour_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tour_locations_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tour_locations_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_media: {
        Row: {
          created_at: string
          id: string
          is_cover: boolean
          is_demo: boolean
          sort_order: number
          tour_id: string
          url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_cover?: boolean
          is_demo?: boolean
          sort_order?: number
          tour_id: string
          url: string
        }
        Update: {
          created_at?: string
          id?: string
          is_cover?: boolean
          is_demo?: boolean
          sort_order?: number
          tour_id?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "tour_media_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_meeting: {
        Row: {
          lat: number | null
          lng: number | null
          meeting_time: string | null
          time_zone: string
          tour_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          lat?: number | null
          lng?: number | null
          meeting_time?: string | null
          time_zone?: string
          tour_id: string
          updated_at?: string
        }
        Update: {
          lat?: number | null
          lng?: number | null
          meeting_time?: string | null
          time_zone?: string
          tour_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tour_meeting_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: true
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_moderation_edits: {
        Row: {
          created_at: string
          editor_id: string | null
          fields: string[]
          id: string
          note: string | null
          seen_at: string | null
          tour_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          editor_id?: string | null
          fields: string[]
          id?: string
          note?: string | null
          seen_at?: string | null
          tour_id: string
        }
        Update: {
          created_at?: string
          editor_id?: string | null
          fields?: string[]
          id?: string
          note?: string | null
          seen_at?: string | null
          tour_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tour_moderation_edits_editor_id_fkey"
            columns: ["editor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tour_moderation_edits_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_request_hits: {
        Row: {
          day: string
          n: number
          visitor: string
        }
        ComputedFields: never
        Insert: {
          day: string
          n?: number
          visitor: string
        }
        Update: {
          day?: string
          n?: number
          visitor?: string
        }
        Relationships: []
      }
      tour_requests: {
        Row: {
          category_id: string | null
          created_at: string
          duration: string | null
          format: string | null
          id: string
          lang: string
          month: number | null
          price_max: number | null
          source: string
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          created_at?: string
          duration?: string | null
          format?: string | null
          id?: string
          lang?: string
          month?: number | null
          price_max?: number | null
          source?: string
        }
        Update: {
          category_id?: string | null
          created_at?: string
          duration?: string | null
          format?: string | null
          id?: string
          lang?: string
          month?: number | null
          price_max?: number | null
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "tour_requests_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_review_snapshots: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          snapshot: NonNullable<Json>
          tour_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          snapshot: NonNullable<Json>
          tour_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          snapshot?: NonNullable<Json>
          tour_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tour_review_snapshots_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_stat_hits: {
        Row: {
          day: string
          kind: string
          tour_id: string
          visitor: string
        }
        ComputedFields: never
        Insert: {
          day: string
          kind: string
          tour_id: string
          visitor: string
        }
        Update: {
          day?: string
          kind?: string
          tour_id?: string
          visitor?: string
        }
        Relationships: []
      }
      tour_stat_salts: {
        Row: {
          day: string
          salt: string
        }
        ComputedFields: never
        Insert: {
          day: string
          salt: string
        }
        Update: {
          day?: string
          salt?: string
        }
        Relationships: []
      }
      tour_stops: {
        Row: {
          city_id: string | null
          country_code: string
          custom_city: string | null
          id: string
          nights: number | null
          position: number
          tour_id: string
        }
        ComputedFields: never
        Insert: {
          city_id?: string | null
          country_code: string
          custom_city?: string | null
          id?: string
          nights?: number | null
          position: number
          tour_id: string
        }
        Update: {
          city_id?: string | null
          country_code?: string
          custom_city?: string | null
          id?: string
          nights?: number | null
          position?: number
          tour_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tour_stops_city_id_fkey"
            columns: ["city_id"]
            isOneToOne: false
            referencedRelation: "world_cities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tour_stops_country_code_fkey"
            columns: ["country_code"]
            isOneToOne: false
            referencedRelation: "world_countries"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "tour_stops_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
        ]
      }
      tour_translations: {
        Row: {
          created_at: string
          description: string | null
          id: string
          included: string[]
          is_demo: boolean
          lang: string
          not_included: string[]
          requirements: string | null
          short_description: string | null
          source: string
          title: string
          tour_id: string
          updated_at: string
          what_to_bring: string[]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          included?: string[]
          is_demo?: boolean
          lang: string
          not_included?: string[]
          requirements?: string | null
          short_description?: string | null
          source?: string
          title: string
          tour_id: string
          updated_at?: string
          what_to_bring?: string[]
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          included?: string[]
          is_demo?: boolean
          lang?: string
          not_included?: string[]
          requirements?: string | null
          short_description?: string | null
          source?: string
          title?: string
          tour_id?: string
          updated_at?: string
          what_to_bring?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "tour_translations_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
        ]
      }
      tours: {
        Row: {
          admin_hidden_reason: string | null
          allow_custom_date: boolean
          average_rating: number
          created_at: string
          custom_activities: string[]
          deleted_at: string | null
          description: string | null
          difficulty: string
          duration_hours: number | null
          edited_after_review: boolean
          end_point: string | null
          format: string
          hotel_stars: number | null
          id: string
          included: string[]
          includes_flight: boolean
          includes_insurance: boolean
          includes_transfer: boolean
          is_demo: boolean
          is_promoted: boolean
          is_top_pick: boolean
          max_participants: number | null
          meal_plan: string | null
          min_age: number | null
          min_participants: number | null
          not_included: string[]
          organizer_id: string
          original_language: string
          price_kgs: number
          promoted_until: string | null
          published_at: string | null
          rating_1: number
          rating_2: number
          rating_3: number
          rating_4: number
          rating_5: number
          rejection_codes: string[]
          rejection_reason: string | null
          requirements: string | null
          review_claimed_at: string | null
          review_claimed_by: string | null
          season_months: number[] | null
          short_description: string | null
          slug: string
          start_point: string | null
          status: string
          submitted_at: string | null
          title: string
          top_pick_until: string | null
          total_reviews: number
          updated_at: string
          what_to_bring: string[]
          whatsapp: string | null
          _participants_tour: Json | null
        }
        ComputedFields: "_participants_tour"
        Insert: {
          admin_hidden_reason?: string | null
          allow_custom_date?: boolean
          average_rating?: number
          created_at?: string
          custom_activities?: string[]
          deleted_at?: string | null
          description?: string | null
          difficulty?: string
          duration_hours?: number | null
          edited_after_review?: boolean
          end_point?: string | null
          format?: string
          hotel_stars?: number | null
          id?: string
          included?: string[]
          includes_flight?: boolean
          includes_insurance?: boolean
          includes_transfer?: boolean
          is_demo?: boolean
          is_promoted?: boolean
          is_top_pick?: boolean
          max_participants?: number | null
          meal_plan?: string | null
          min_age?: number | null
          min_participants?: number | null
          not_included?: string[]
          organizer_id: string
          original_language?: string
          price_kgs: number
          promoted_until?: string | null
          published_at?: string | null
          rating_1?: number
          rating_2?: number
          rating_3?: number
          rating_4?: number
          rating_5?: number
          rejection_codes?: string[]
          rejection_reason?: string | null
          requirements?: string | null
          review_claimed_at?: string | null
          review_claimed_by?: string | null
          season_months?: number[] | null
          short_description?: string | null
          slug: string
          start_point?: string | null
          status?: string
          submitted_at?: string | null
          title: string
          top_pick_until?: string | null
          total_reviews?: number
          updated_at?: string
          what_to_bring?: string[]
          whatsapp?: string | null
        }
        Update: {
          admin_hidden_reason?: string | null
          allow_custom_date?: boolean
          average_rating?: number
          created_at?: string
          custom_activities?: string[]
          deleted_at?: string | null
          description?: string | null
          difficulty?: string
          duration_hours?: number | null
          edited_after_review?: boolean
          end_point?: string | null
          format?: string
          hotel_stars?: number | null
          id?: string
          included?: string[]
          includes_flight?: boolean
          includes_insurance?: boolean
          includes_transfer?: boolean
          is_demo?: boolean
          is_promoted?: boolean
          is_top_pick?: boolean
          max_participants?: number | null
          meal_plan?: string | null
          min_age?: number | null
          min_participants?: number | null
          not_included?: string[]
          organizer_id?: string
          original_language?: string
          price_kgs?: number
          promoted_until?: string | null
          published_at?: string | null
          rating_1?: number
          rating_2?: number
          rating_3?: number
          rating_4?: number
          rating_5?: number
          rejection_codes?: string[]
          rejection_reason?: string | null
          requirements?: string | null
          review_claimed_at?: string | null
          review_claimed_by?: string | null
          season_months?: number[] | null
          short_description?: string | null
          slug?: string
          start_point?: string | null
          status?: string
          submitted_at?: string | null
          title?: string
          top_pick_until?: string | null
          total_reviews?: number
          updated_at?: string
          what_to_bring?: string[]
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "tours_organizer_id_fkey"
            columns: ["organizer_id"]
            isOneToOne: false
            referencedRelation: "organizer_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      trash: {
        Row: {
          by_owner: boolean
          data: Json | null
          deleted_at: string
          deleted_by: string | null
          entity_id: string
          id: string
          kind: string
          owner_id: string | null
          photos: string[]
          purge_after: string
          seller_id: string | null
          title: string
          warned_at: string | null
          _trash_json: Json | null
          _trash_owner: string | null
          _trash_purge: boolean | null
          _trash_warn: boolean | null
        }
        ComputedFields:
          | "_trash_json"
          | "_trash_owner"
          | "_trash_purge"
          | "_trash_warn"
        Insert: {
          by_owner?: boolean
          data?: Json | null
          deleted_at?: string
          deleted_by?: string | null
          entity_id: string
          id?: string
          kind: string
          owner_id?: string | null
          photos?: string[]
          purge_after?: string
          seller_id?: string | null
          title?: string
          warned_at?: string | null
        }
        Update: {
          by_owner?: boolean
          data?: Json | null
          deleted_at?: string
          deleted_by?: string | null
          entity_id?: string
          id?: string
          kind?: string
          owner_id?: string | null
          photos?: string[]
          purge_after?: string
          seller_id?: string | null
          title?: string
          warned_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "trash_deleted_by_fkey"
            columns: ["deleted_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trash_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "trash_seller_id_fkey"
            columns: ["seller_id"]
            isOneToOne: false
            referencedRelation: "shop_sellers"
            referencedColumns: ["id"]
          },
        ]
      }
      travel_activities: {
        Row: {
          created_at: string
          icon: string
          id: string
          is_active: boolean
          name_en: string
          name_ru: string
          names: NonNullable<Json>
          slug: string
          sort_order: number
          synonyms: string[]
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          icon: string
          id?: string
          is_active?: boolean
          name_en: string
          name_ru: string
          names?: NonNullable<Json>
          slug: string
          sort_order?: number
          synonyms?: string[]
        }
        Update: {
          created_at?: string
          icon?: string
          id?: string
          is_active?: boolean
          name_en?: string
          name_ru?: string
          names?: NonNullable<Json>
          slug?: string
          sort_order?: number
          synonyms?: string[]
        }
        Relationships: []
      }
      traveller_xp: {
        Row: {
          league_code: string
          total: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          league_code?: string
          total?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          league_code?: string
          total?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "traveller_xp_league_code_fkey"
            columns: ["league_code"]
            isOneToOne: false
            referencedRelation: "xp_leagues"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "traveller_xp_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      tutorial_videos: {
        Row: {
          audience: string
          created_at: string
          description_en: string | null
          description_ky: string | null
          description_ru: string | null
          duration_seconds: number | null
          id: string
          is_active: boolean
          poster_url: string | null
          slug: string
          sort_order: number
          title_en: string | null
          title_ky: string | null
          title_ru: string
          updated_at: string
          video_url: string | null
          youtube_url: string | null
        }
        ComputedFields: never
        Insert: {
          audience?: string
          created_at?: string
          description_en?: string | null
          description_ky?: string | null
          description_ru?: string | null
          duration_seconds?: number | null
          id?: string
          is_active?: boolean
          poster_url?: string | null
          slug: string
          sort_order?: number
          title_en?: string | null
          title_ky?: string | null
          title_ru: string
          updated_at?: string
          video_url?: string | null
          youtube_url?: string | null
        }
        Update: {
          audience?: string
          created_at?: string
          description_en?: string | null
          description_ky?: string | null
          description_ru?: string | null
          duration_seconds?: number | null
          id?: string
          is_active?: boolean
          poster_url?: string | null
          slug?: string
          sort_order?: number
          title_en?: string | null
          title_ky?: string | null
          title_ru?: string
          updated_at?: string
          video_url?: string | null
          youtube_url?: string | null
        }
        Relationships: []
      }
      user_blocks: {
        Row: {
          blocked_id: string
          blocker_id: string
          created_at: string
        }
        ComputedFields: never
        Insert: {
          blocked_id: string
          blocker_id: string
          created_at?: string
        }
        Update: {
          blocked_id?: string
          blocker_id?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_blocks_blocked_id_fkey"
            columns: ["blocked_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_blocks_blocker_id_fkey"
            columns: ["blocker_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_accounts: {
        Row: {
          bsuid: string | null
          created_at: string
          last_login_at: string | null
          phone: string | null
          user_id: string
          verified_at: string
        }
        ComputedFields: never
        Insert: {
          bsuid?: string | null
          created_at?: string
          last_login_at?: string | null
          phone?: string | null
          user_id: string
          verified_at?: string
        }
        Update: {
          bsuid?: string | null
          created_at?: string
          last_login_at?: string | null
          phone?: string | null
          user_id?: string
          verified_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_accounts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_auth_codes: {
        Row: {
          attempts: number
          code_hash: string
          created_at: string
          expires_at: string
          id: string
          intent: NonNullable<Json>
          ip_hash: string | null
          link_user_id: string | null
          mode: string
          phone: string
          sent: boolean | null
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          created_at?: string
          expires_at: string
          id: string
          intent?: NonNullable<Json>
          ip_hash?: string | null
          link_user_id?: string | null
          mode: string
          phone: string
          sent?: boolean | null
          used_at?: string | null
        }
        Update: {
          attempts?: number
          code_hash?: string
          created_at?: string
          expires_at?: string
          id?: string
          intent?: NonNullable<Json>
          ip_hash?: string | null
          link_user_id?: string | null
          mode?: string
          phone?: string
          sent?: boolean | null
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_auth_codes_link_user_id_fkey"
            columns: ["link_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      whatsapp_login_requests: {
        Row: {
          bsuid: string | null
          code_hash: string
          confirmed_at: string | null
          consumed_at: string | null
          created_at: string
          expires_at: string
          id: string
          intent: NonNullable<Json>
          ip_hash: string | null
          link_user_id: string | null
          mode: string
          phone: string | null
          poll_hash: string
          refuse_reason: string | null
          status: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          bsuid?: string | null
          code_hash: string
          confirmed_at?: string | null
          consumed_at?: string | null
          created_at?: string
          expires_at: string
          id: string
          intent?: NonNullable<Json>
          ip_hash?: string | null
          link_user_id?: string | null
          mode: string
          phone?: string | null
          poll_hash: string
          refuse_reason?: string | null
          status?: string
          user_id?: string | null
        }
        Update: {
          bsuid?: string | null
          code_hash?: string
          confirmed_at?: string | null
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          intent?: NonNullable<Json>
          ip_hash?: string | null
          link_user_id?: string | null
          mode?: string
          phone?: string | null
          poll_hash?: string
          refuse_reason?: string | null
          status?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "whatsapp_login_requests_link_user_id_fkey"
            columns: ["link_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "whatsapp_login_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      wish_intents: {
        Row: {
          created_at: string
          owner_id: string
          tour_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          owner_id: string
          tour_id: string
          user_id: string
        }
        Update: {
          created_at?: string
          owner_id?: string
          tour_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wish_intents_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wish_intents_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wish_intents_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      wish_match_log: {
        Row: {
          created_at: string
          tour_id: string
          user_high: string
          user_low: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          tour_id: string
          user_high: string
          user_low: string
        }
        Update: {
          created_at?: string
          tour_id?: string
          user_high?: string
          user_low?: string
        }
        Relationships: [
          {
            foreignKeyName: "wish_match_log_tour_id_fkey"
            columns: ["tour_id"]
            isOneToOne: false
            referencedRelation: "tours"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wish_match_log_user_high_fkey"
            columns: ["user_high"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "wish_match_log_user_low_fkey"
            columns: ["user_low"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      world_cities: {
        Row: {
          country_code: string
          created_at: string
          id: string
          name_en: string
          name_ru: string
          names: NonNullable<Json>
          popular: number | null
          slug: string
          synonyms: string[]
        }
        ComputedFields: never
        Insert: {
          country_code: string
          created_at?: string
          id?: string
          name_en: string
          name_ru: string
          names?: NonNullable<Json>
          popular?: number | null
          slug: string
          synonyms?: string[]
        }
        Update: {
          country_code?: string
          created_at?: string
          id?: string
          name_en?: string
          name_ru?: string
          names?: NonNullable<Json>
          popular?: number | null
          slug?: string
          synonyms?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "world_cities_country_code_fkey"
            columns: ["country_code"]
            isOneToOne: false
            referencedRelation: "world_countries"
            referencedColumns: ["code"]
          },
        ]
      }
      world_countries: {
        Row: {
          code: string
          continent: string
          name_en: string
          name_ru: string
          names: NonNullable<Json>
          popular: number | null
          synonyms: string[]
        }
        ComputedFields: never
        Insert: {
          code: string
          continent: string
          name_en: string
          name_ru: string
          names?: NonNullable<Json>
          popular?: number | null
          synonyms?: string[]
        }
        Update: {
          code?: string
          continent?: string
          name_en?: string
          name_ru?: string
          names?: NonNullable<Json>
          popular?: number | null
          synonyms?: string[]
        }
        Relationships: []
      }
      xp_achievements: {
        Row: {
          bonus: number
          code: string
          descriptions: NonNullable<Json>
          enabled: boolean
          names: NonNullable<Json>
          rarity: string
          share_texts: NonNullable<Json>
          sort: number
        }
        ComputedFields: never
        Insert: {
          bonus?: number
          code: string
          descriptions: NonNullable<Json>
          enabled?: boolean
          names: NonNullable<Json>
          rarity: string
          share_texts: NonNullable<Json>
          sort: number
        }
        Update: {
          bonus?: number
          code?: string
          descriptions?: NonNullable<Json>
          enabled?: boolean
          names?: NonNullable<Json>
          rarity?: string
          share_texts?: NonNullable<Json>
          sort?: number
        }
        Relationships: []
      }
      xp_auto_achievements: {
        Row: {
          code: string
          created_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          user_id: string
        }
        Update: {
          code?: string
          created_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xp_auto_achievements_code_fkey"
            columns: ["code"]
            isOneToOne: false
            referencedRelation: "xp_achievements"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "xp_auto_achievements_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      xp_booking_completions: {
        Row: {
          award_after: string
          awarded_at: string | null
          booking_id: string
          dispute_note: string | null
          disputed_at: string | null
          disputed_by: string | null
          facts: NonNullable<Json>
          marked_at: string
          marked_by: string | null
          marked_by_role: string
          participants: string[]
        }
        ComputedFields: never
        Insert: {
          award_after: string
          awarded_at?: string | null
          booking_id: string
          dispute_note?: string | null
          disputed_at?: string | null
          disputed_by?: string | null
          facts: NonNullable<Json>
          marked_at?: string
          marked_by?: string | null
          marked_by_role: string
          participants: string[]
        }
        Update: {
          award_after?: string
          awarded_at?: string | null
          booking_id?: string
          dispute_note?: string | null
          disputed_at?: string | null
          disputed_by?: string | null
          facts?: NonNullable<Json>
          marked_at?: string
          marked_by?: string | null
          marked_by_role?: string
          participants?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "xp_booking_completions_booking_id_fkey"
            columns: ["booking_id"]
            isOneToOne: true
            referencedRelation: "bookings"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xp_booking_completions_disputed_by_fkey"
            columns: ["disputed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xp_booking_completions_marked_by_fkey"
            columns: ["marked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      xp_claim_photos: {
        Row: {
          claim_id: string
          created_at: string
          exif: Json | null
          id: number
          path: string
          sha256: string
        }
        ComputedFields: never
        Insert: {
          claim_id: string
          created_at?: string
          exif?: Json | null
          id?: number
          path: string
          sha256: string
        }
        Update: {
          claim_id?: string
          created_at?: string
          exif?: Json | null
          id?: number
          path?: string
          sha256?: string
        }
        Relationships: [
          {
            foreignKeyName: "xp_claim_photos_claim_id_fkey"
            columns: ["claim_id"]
            isOneToOne: false
            referencedRelation: "xp_claims"
            referencedColumns: ["id"]
          },
        ]
      }
      xp_claims: {
        Row: {
          achievement_codes: string[] | null
          altitude: number | null
          claimed_at: string | null
          claimed_by: string | null
          created_at: string
          days: number | null
          decided_at: string | null
          decided_by: string | null
          description: string
          hike_date: string
          id: string
          info_added_at: string | null
          info_request: string | null
          info_requested_at: string | null
          info_requested_by: string | null
          info_text: string | null
          kind: string
          location_id: string | null
          place_text: string | null
          reason_code: string | null
          region_code: string | null
          staff_comment: string | null
          status: string
          user_id: string
          xp_awarded: number | null
        }
        ComputedFields: never
        Insert: {
          achievement_codes?: string[] | null
          altitude?: number | null
          claimed_at?: string | null
          claimed_by?: string | null
          created_at?: string
          days?: number | null
          decided_at?: string | null
          decided_by?: string | null
          description?: string
          hike_date: string
          id?: string
          info_added_at?: string | null
          info_request?: string | null
          info_requested_at?: string | null
          info_requested_by?: string | null
          info_text?: string | null
          kind: string
          location_id?: string | null
          place_text?: string | null
          reason_code?: string | null
          region_code?: string | null
          staff_comment?: string | null
          status?: string
          user_id: string
          xp_awarded?: number | null
        }
        Update: {
          achievement_codes?: string[] | null
          altitude?: number | null
          claimed_at?: string | null
          claimed_by?: string | null
          created_at?: string
          days?: number | null
          decided_at?: string | null
          decided_by?: string | null
          description?: string
          hike_date?: string
          id?: string
          info_added_at?: string | null
          info_request?: string | null
          info_requested_at?: string | null
          info_requested_by?: string | null
          info_text?: string | null
          kind?: string
          location_id?: string | null
          place_text?: string | null
          reason_code?: string | null
          region_code?: string | null
          staff_comment?: string | null
          status?: string
          user_id?: string
          xp_awarded?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "xp_claims_claimed_by_fkey"
            columns: ["claimed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xp_claims_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xp_claims_info_requested_by_fkey"
            columns: ["info_requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xp_claims_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xp_claims_region_code_fkey"
            columns: ["region_code"]
            isOneToOne: false
            referencedRelation: "battle_regions"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "xp_claims_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      xp_events: {
        Row: {
          created_at: string
          delivered_at: string | null
          delivery: string | null
          delivery_attempts: number
          delivery_error: string | null
          id: number
          kind: string
          payload: NonNullable<Json>
          quiet: boolean
          seen_at: string | null
          user_id: string
          _xp_event_data: Json | null
          _xp_event_send: undefined | null
        }
        ComputedFields: "_xp_event_data" | "_xp_event_send"
        Insert: {
          created_at?: string
          delivered_at?: string | null
          delivery?: string | null
          delivery_attempts?: number
          delivery_error?: string | null
          id?: number
          kind: string
          payload?: NonNullable<Json>
          quiet?: boolean
          seen_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          delivered_at?: string | null
          delivery?: string | null
          delivery_attempts?: number
          delivery_error?: string | null
          id?: number
          kind?: string
          payload?: NonNullable<Json>
          quiet?: boolean
          seen_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xp_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      xp_leagues: {
        Row: {
          code: string
          color_token: string
          names: NonNullable<Json>
          perks: NonNullable<Json>
          sort: number
          threshold: number
        }
        ComputedFields: never
        Insert: {
          code: string
          color_token: string
          names: NonNullable<Json>
          perks?: NonNullable<Json>
          sort: number
          threshold: number
        }
        Update: {
          code?: string
          color_token?: string
          names?: NonNullable<Json>
          perks?: NonNullable<Json>
          sort?: number
          threshold?: number
        }
        Relationships: []
      }
      xp_ledger: {
        Row: {
          actor_id: string | null
          amount: number
          comment: string | null
          created_at: string
          id: number
          reason_code: string | null
          reversed_by: number | null
          reverses_id: number | null
          rule_code: string
          source: string
          source_ref: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          amount: number
          comment?: string | null
          created_at?: string
          id?: number
          reason_code?: string | null
          reversed_by?: number | null
          reverses_id?: number | null
          rule_code: string
          source: string
          source_ref?: string | null
          user_id: string
        }
        Update: {
          actor_id?: string | null
          amount?: number
          comment?: string | null
          created_at?: string
          id?: number
          reason_code?: string | null
          reversed_by?: number | null
          reverses_id?: number | null
          rule_code?: string
          source?: string
          source_ref?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xp_ledger_actor_id_fkey"
            columns: ["actor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xp_ledger_reversed_by_fkey"
            columns: ["reversed_by"]
            isOneToOne: false
            referencedRelation: "xp_ledger"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xp_ledger_reverses_id_fkey"
            columns: ["reverses_id"]
            isOneToOne: false
            referencedRelation: "xp_ledger"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xp_ledger_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      xp_place_tags: {
        Row: {
          location_id: string
          tag: string
        }
        ComputedFields: never
        Insert: {
          location_id: string
          tag: string
        }
        Update: {
          location_id?: string
          tag?: string
        }
        Relationships: [
          {
            foreignKeyName: "xp_place_tags_location_id_fkey"
            columns: ["location_id"]
            isOneToOne: false
            referencedRelation: "locations"
            referencedColumns: ["id"]
          },
        ]
      }
      xp_restrictions: {
        Row: {
          at: string
          battle_banned_until: string | null
          battle_reason: string | null
          battle_set_by: string | null
          by: string | null
          claims_banned_until: string | null
          claims_reason: string | null
          claims_set_by: string | null
          reason: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          at?: string
          battle_banned_until?: string | null
          battle_reason?: string | null
          battle_set_by?: string | null
          by?: string | null
          claims_banned_until?: string | null
          claims_reason?: string | null
          claims_set_by?: string | null
          reason?: string | null
          user_id: string
        }
        Update: {
          at?: string
          battle_banned_until?: string | null
          battle_reason?: string | null
          battle_set_by?: string | null
          by?: string | null
          claims_banned_until?: string | null
          claims_reason?: string | null
          claims_set_by?: string | null
          reason?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xp_restrictions_battle_set_by_fkey"
            columns: ["battle_set_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xp_restrictions_by_fkey"
            columns: ["by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xp_restrictions_claims_set_by_fkey"
            columns: ["claims_set_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xp_restrictions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      xp_rules: {
        Row: {
          amount: number
          code: string
          enabled: boolean
          params: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          amount: number
          code: string
          enabled?: boolean
          params?: NonNullable<Json>
        }
        Update: {
          amount?: number
          code?: string
          enabled?: boolean
          params?: NonNullable<Json>
        }
        Relationships: []
      }
      xp_user_achievements: {
        Row: {
          code: string
          ledger_id: number | null
          unlocked_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          code: string
          ledger_id?: number | null
          unlocked_at?: string
          user_id: string
        }
        Update: {
          code?: string
          ledger_id?: number | null
          unlocked_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xp_user_achievements_code_fkey"
            columns: ["code"]
            isOneToOne: false
            referencedRelation: "xp_achievements"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "xp_user_achievements_ledger_id_fkey"
            columns: ["ledger_id"]
            isOneToOne: false
            referencedRelation: "xp_ledger"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xp_user_achievements_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      _app_error_scrub: { Args: { _text: string }; Returns: string }
      _app_error_sender: { Args: Record<PropertyKey, never>; Returns: string }
      _app_error_write: {
        Args: {
          _fingerprint: string
          _lang: string
          _message: string
          _path: string
          _release: string
          _source: string
          _stack: string
          _user_agent: string
          _user_id: string
        }
        Returns: undefined
      }
      _are_friends: { Args: { _a: string; _b: string }; Returns: boolean }
      _battle_add: {
        Args: {
          p_amount: number
          p_ledger: number
          p_region: string
          p_season: string
          p_user: string
        }
        Returns: undefined
      }
      _battle_award_season: { Args: { p_season: string }; Returns: undefined }
      _battle_badge_hidden: {
        Args: { p_code: string; p_user: string }
        Returns: boolean
      }
      _battle_check_banned: { Args: { p_user: string }; Returns: undefined }
      _battle_check_region_change: {
        Args: { p_changed_at: string }
        Returns: undefined
      }
      _battle_days_left: {
        Args: { p_at: string; p_season: string }
        Returns: number
      }
      _battle_listeners: {
        Args: { p_at: string }
        Returns: {
          battle_region: string
          user_id: string
        }[]
      }
      _battle_news_hours: { Args: { p_at: string }; Returns: boolean }
      _battle_open: { Args: Record<PropertyKey, never>; Returns: boolean }
      _battle_people: {
        Args: { p_season: string }
        Returns: {
          battle_region: string
          city: string
          show_city: boolean
          show_in_ranking: boolean
          user_id: string
        }[]
      }
      _battle_region_scores: {
        Args: { p_season: string }
        Returns: {
          code: string
          participants: number
          place: number
          points: number
          reached_at: string
        }[]
      }
      _battle_season_at: { Args: { p_at: string }; Returns: string }
      _battle_season_status: {
        Args: { p_closed: string; p_starts: string }
        Returns: string
      }
      _battle_write_results: { Args: { p_season: string }; Returns: undefined }
      _bishkek_today: { Args: Record<PropertyKey, never>; Returns: string }
      _blocked_pair: { Args: { _a: string; _b: string }; Returns: boolean }
      _booking_chat_blocked: { Args: { _booking: string }; Returns: boolean }
      _booking_chat_notify: {
        Args: {
          _m: Omit<
            Database["public"]["Tables"]["booking_messages"]["Row"],
            Database["public"]["Tables"]["booking_messages"]["ComputedFields"]
          >
          _to: string
        }
        Returns: undefined
      }
      _booking_chat_open: { Args: { _booking: string }; Returns: boolean }
      _booking_chat_other: {
        Args: { _booking: string; _role: string }
        Returns: string
      }
      _booking_chat_role: {
        Args: { _booking: string; _uid: string }
        Returns: string
      }
      _booking_group: { Args: { _booking_id: string }; Returns: Json }
      _booking_remind: {
        Args: { _booking_id: string; _rule: string }
        Returns: undefined
      }
      _change_booking_status: {
        Args: {
          _actor: string
          booking_id: string
          new_status: string
          reason?: string
        }
        Returns: undefined
      }
      _chat_cyrillic: { Args: { _norm: string }; Returns: string }
      _chat_decide: {
        Args: {
          _action: string
          _key: string
          _note: string
          _reason: string
          _source: string
          _staff: string
          _target: string
        }
        Returns: undefined
      }
      _chat_filter: { Args: { _body: string }; Returns: Json }
      _chat_flags: { Args: { _body: string }; Returns: string[] }
      _chat_normalize: { Args: { _body: string }; Returns: string }
      _chat_notice: {
        Args: { _data: Json; _key: string; _kind: string; _to: string }
        Returns: undefined
      }
      _chat_person_name: { Args: { _id: string }; Returns: string }
      _chat_restriction_sync: { Args: { _user: string }; Returns: undefined }
      _chat_screen: {
        Args: { _body: string; _chat: string; _uid: string }
        Returns: string
      }
      _chat_send_claim: {
        Args: { _body: string; _client: string; _kind: string; _uid: string }
        Returns: Json
      }
      _chat_send_done: {
        Args: { _answer: Json; _client: string; _uid: string }
        Returns: Json
      }
      _chat_signal: {
        Args: {
          _category: string
          _kind: string
          _paused?: boolean
          _user: string
        }
        Returns: undefined
      }
      _chat_spelled: { Args: { _text: string }; Returns: string }
      _create_booking: {
        Args: {
          _uid: string
          comment: string
          contact_email: string
          contact_name: string
          contact_phone: string
          desired_date: string
          group_trip_id?: string
          participants_count: number
          tour_id: string
        }
        Returns: string
      }
      _departure_seat_free: { Args: { _departure_id: string }; Returns: number }
      _departure_taken: { Args: { _departure_id: string }; Returns: number }
      _departure_visible: {
        Args: {
          _d: Omit<
            Database["public"]["Tables"]["tour_departures"]["Row"],
            Database["public"]["Tables"]["tour_departures"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      _esim_league_percent: {
        Args: { _uid: string }
        Returns: Record<string, unknown>
      }
      _esim_league_price: {
        Args: { _cost: number; _list: number; _percent: number }
        Returns: number
      }
      _esim_perk_percent: { Args: { _perks: Json }; Returns: number }
      _esim_real_percent: {
        Args: { _list: number; _price: number }
        Returns: number
      }
      _event_json: {
        Args: {
          _e: Omit<
            Database["public"]["Tables"]["social_events"]["Row"],
            Database["public"]["Tables"]["social_events"]["ComputedFields"]
          >
          _lang: string
          _viewer: string
        }
        Returns: Json
      }
      _event_visible: {
        Args: {
          _e: Omit<
            Database["public"]["Tables"]["social_events"]["Row"],
            Database["public"]["Tables"]["social_events"]["ComputedFields"]
          >
          _viewer: string
        }
        Returns: boolean
      }
      _flag_on: { Args: { _key: string; _uid?: string }; Returns: boolean }
      _friend_chat_notify: {
        Args: {
          _m: Omit<
            Database["public"]["Tables"]["friend_messages"]["Row"],
            Database["public"]["Tables"]["friend_messages"]["ComputedFields"]
          >
          _to: string
        }
        Returns: undefined
      }
      _friend_chat_peer: {
        Args: { _uid: string; _username: string }
        Returns: string
      }
      _friend_ids: { Args: { _uid: string }; Returns: string[] }
      _friend_person: { Args: { _id: string }; Returns: Json }
      _friends_accepted: {
        Args: { _acceptor: string; _requester: string }
        Returns: undefined
      }
      _game_award: {
        Args: { p_game: string; p_run: string; p_user: string }
        Returns: Json
      }
      _game_open: {
        Args: { p_game: string; p_user: string }
        Returns: undefined
      }
      _game_state: { Args: { p_game: string; p_user: string }; Returns: Json }
      _hotel_access: {
        Args: { _closed?: boolean; _host: string; _write: boolean }
        Returns: boolean
      }
      _hotel_amenities: { Args: Record<PropertyKey, never>; Returns: string[] }
      _hotel_assert_ready: {
        Args: {
          _h: Omit<
            Database["public"]["Tables"]["hotels"]["Row"],
            Database["public"]["Tables"]["hotels"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      _hotel_calendar_range: {
        Args: { _from: string; _to: string }
        Returns: undefined
      }
      _hotel_card: {
        Args: {
          _lang: string
          h: Omit<
            Database["public"]["Tables"]["hotels"]["Row"],
            Database["public"]["Tables"]["hotels"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _hotel_dates_ok: { Args: { _in: string; _out: string }; Returns: boolean }
      _hotel_email: {
        Args: {
          _data: Json
          _key: string
          _kind: string
          _lang: string
          _user: string
        }
        Returns: undefined
      }
      _hotel_email_of: { Args: { _user: string }; Returns: string }
      _hotel_guest_notify: {
        Args: {
          _more?: Json
          _status: string
          r: Omit<
            Database["public"]["Tables"]["hotel_requests"]["Row"],
            Database["public"]["Tables"]["hotel_requests"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      _hotel_guest_stayed: {
        Args: {
          r: Omit<
            Database["public"]["Tables"]["hotel_requests"]["Row"],
            Database["public"]["Tables"]["hotel_requests"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      _hotel_host_notify: {
        Args: { _data: Json; _host: string; _key: string; _kind: string }
        Returns: undefined
      }
      _hotel_host_of: {
        Args: { _closed?: boolean; _write: boolean; p_host: string }
        Returns: {
          blocked_off: boolean
          created_at: string
          id: string
          is_active: boolean
          name: string
          region_id: string | null
          updated_at: string
          user_id: string | null
          whatsapp: string | null
        }
        SetofOptions: {
          from: "*"
          to: "hotel_hosts"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _hotel_host_reachable: {
        Args: {
          s: Omit<
            Database["public"]["Tables"]["hotel_hosts"]["Row"],
            Database["public"]["Tables"]["hotel_hosts"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      _hotel_int: {
        Args: { _d: Json; _key: string; _max: number; _min: number }
        Returns: number
      }
      _hotel_kinds: { Args: Record<PropertyKey, never>; Returns: string[] }
      _hotel_langs: {
        Args: {
          h: Omit<
            Database["public"]["Tables"]["hotels"]["Row"],
            Database["public"]["Tables"]["hotels"]["ComputedFields"]
          >
        }
        Returns: string[]
      }
      _hotel_log: {
        Args: {
          _action: string
          _entity: string
          _host: string
          _id: string
          _new: Json
          _old: Json
        }
        Returns: undefined
      }
      _hotel_log_forget: { Args: { _host: string }; Returns: undefined }
      _hotel_needs_staff: {
        Args: {
          s: Omit<
            Database["public"]["Tables"]["hotel_hosts"]["Row"],
            Database["public"]["Tables"]["hotel_hosts"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      _hotel_parse: {
        Args: { _known: string[]; _owners: string[]; p: Json }
        Returns: {
          address: string | null
          amenities: string[]
          check_in_time: string
          check_out_time: string
          created_at: string
          description: string
          description_en: string | null
          description_ky: string | null
          edited_after_review: boolean
          host_id: string
          id: string
          is_active: boolean
          is_sample: boolean
          kids_ok: boolean
          kind: string
          lat: number | null
          lng: number | null
          location_id: string | null
          pets_ok: boolean
          photos: string[]
          place: string | null
          published_at: string | null
          rating_avg: number
          rating_count: number
          region_id: string
          reject_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          rules: string | null
          season_months: number[]
          slug: string
          sort_order: number
          status: string
          submitted_at: string | null
          title: string
          title_en: string | null
          title_ky: string | null
          updated_at: string
          whatsapp: string | null
        }
        SetofOptions: {
          from: "*"
          to: "hotels"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _hotel_photos_check: {
        Args: { _known: string[]; _owners: string[]; _photos: string[] }
        Returns: undefined
      }
      _hotel_photos_of: { Args: { _hotel: string }; Returns: string[] }
      _hotel_photos_purge: { Args: { _photos: string[] }; Returns: undefined }
      _hotel_rating_lock: { Args: { _hotel: string }; Returns: undefined }
      _hotel_recalc: { Args: { _hotel: string }; Returns: undefined }
      _hotel_region: { Args: { _d: Json }; Returns: string }
      _hotel_region_name: {
        Args: { _lang: string; _region: string }
        Returns: string
      }
      _hotel_request_data: {
        Args: {
          _lang: string
          r: Omit<
            Database["public"]["Tables"]["hotel_requests"]["Row"],
            Database["public"]["Tables"]["hotel_requests"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _hotel_request_json: {
        Args: {
          _for: string
          _lang: string
          r: Omit<
            Database["public"]["Tables"]["hotel_requests"]["Row"],
            Database["public"]["Tables"]["hotel_requests"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _hotel_review_text: {
        Args: { p_rating: number; p_text: string }
        Returns: string
      }
      _hotel_staff_notify: {
        Args: { _data: Json; _key: string; _kind: string }
        Returns: undefined
      }
      _hotel_text: { Args: { _d: Json; _key: string }; Returns: string }
      _hotel_today: { Args: Record<PropertyKey, never>; Returns: string }
      _hotel_total: {
        Args: {
          _basis: string
          _guests: number
          _price: number
          _quantity: number
        }
        Returns: number
      }
      _hotel_trim: { Args: { _text: string }; Returns: string }
      _hotel_unit_amenities: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      _hotel_unit_booked: {
        Args: { _day: string; _unit: string }
        Returns: number
      }
      _hotel_unit_days: {
        Args: { _from: string; _to: string; _unit: string }
        Returns: {
          blocked: number
          booked: number
          day: string
          free: number
          in_season: boolean
          price: number
          quantity: number
        }[]
      }
      _hotel_unit_kinds: { Args: Record<PropertyKey, never>; Returns: string[] }
      _hotel_unit_lock: {
        Args: { _unit: string }
        Returns: {
          amenities: string[]
          created_at: string
          description: string | null
          description_en: string | null
          description_ky: string | null
          hotel_id: string
          id: string
          is_active: boolean
          kind: string
          max_guests: number
          meals: string
          min_nights: number
          photos: string[]
          price: number
          price_basis: string
          quantity: number
          sort_order: number
          title: string
          title_en: string | null
          title_ky: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "hotel_units"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _hotel_unit_parse: {
        Args: { _known: string[]; _owners: string[]; p: Json }
        Returns: {
          amenities: string[]
          created_at: string
          description: string | null
          description_en: string | null
          description_ky: string | null
          hotel_id: string
          id: string
          is_active: boolean
          kind: string
          max_guests: number
          meals: string
          min_nights: number
          photos: string[]
          price: number
          price_basis: string
          quantity: number
          sort_order: number
          title: string
          title_en: string | null
          title_ky: string | null
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "hotel_units"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _hotel_unit_stay: {
        Args: { _in: string; _out: string; _unit: string }
        Returns: {
          free: number
          in_season: boolean
          night_prices: number[]
          price: number
        }[]
      }
      _hotel_units_full: { Args: { _hotel: string }; Returns: Json }
      _hotel_uuid: { Args: { _d: Json; _key: string }; Returns: string }
      _hotel_visible: {
        Args: {
          h: Omit<
            Database["public"]["Tables"]["hotels"]["Row"],
            Database["public"]["Tables"]["hotels"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      _hotel_whatsapp: { Args: { _d: Json }; Returns: string }
      _hotels_assert_on: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      _hotels_on: { Args: Record<PropertyKey, never>; Returns: boolean }
      _item_visibility: {
        Args: { _kind: string; _owner: string; _ref: string }
        Returns: string
      }
      _league_discount_build: {
        Args: {
          _participants: number
          _price: number
          _rule: Json
          _users: string[]
        }
        Returns: Json
      }
      _league_discount_org: { Args: { _need_flag?: boolean }; Returns: string }
      _league_discount_people: {
        Args: {
          _b: Omit<
            Database["public"]["Tables"]["bookings"]["Row"],
            Database["public"]["Tables"]["bookings"]["ComputedFields"]
          >
        }
        Returns: string[]
      }
      _league_discount_rule: { Args: { _tour: string }; Returns: Json }
      _league_discounts_on: { Args: { _uid: string }; Returns: boolean }
      _league_of: { Args: { _uid: string }; Returns: string }
      _league_price: {
        Args: { _percent: number; _price: number }
        Returns: number
      }
      _league_reaches: {
        Args: { _league: string; _min: string }
        Returns: boolean
      }
      _legal_notice_recipients: {
        Args: Record<PropertyKey, never>
        Returns: {
          chat_id: number
          lang: string
          user_id: string
        }[]
      }
      _matches_today: { Args: { _uid: string }; Returns: number }
      _may_add: { Args: { _target: string; _uid: string }; Returns: boolean }
      _member_covered: {
        Args: { _trip_id: string; _user_id: string }
        Returns: boolean
      }
      _member_went: {
        Args: { _trip_id: string; _user_id: string }
        Returns: boolean
      }
      _mutual_count: { Args: { _a: string; _b: string }; Returns: number }
      _my_push_device: {
        Args: { _token: string; _uid: string }
        Returns: string
      }
      _my_trip_status: { Args: { _trip_id: string }; Returns: string }
      _open_hosted_trip: {
        Args: { _host: string; _tour: string }
        Returns: {
          booking_id: string | null
          code: string
          created_at: string
          desired_date: string
          host_id: string
          id: string
          note: string | null
          seats: number
          status: string
          tour_id: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "group_trips"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _ops_alert_send: { Args: { _items: Json }; Returns: number }
      _ops_item: {
        Args: {
          _firing: boolean
          _repeat?: boolean
          _rule: string
          _value: Json
        }
        Returns: Json
      }
      _ops_rule: {
        Args: {
          _firing: boolean
          _repeat?: boolean
          _rule: string
          _value: Json
        }
        Returns: string
      }
      _organizer_mark: { Args: { _uid: string }; Returns: Json }
      _organizer_response_stats: {
        Args: { _organizer_user: string; _since: string }
        Returns: Json
      }
      _own_tour: {
        Args: { _tour_id: string }
        Returns: {
          admin_hidden_reason: string | null
          allow_custom_date: boolean
          average_rating: number
          created_at: string
          custom_activities: string[]
          deleted_at: string | null
          description: string | null
          difficulty: string
          duration_hours: number | null
          edited_after_review: boolean
          end_point: string | null
          format: string
          hotel_stars: number | null
          id: string
          included: string[]
          includes_flight: boolean
          includes_insurance: boolean
          includes_transfer: boolean
          is_demo: boolean
          is_promoted: boolean
          is_top_pick: boolean
          max_participants: number | null
          meal_plan: string | null
          min_age: number | null
          min_participants: number | null
          not_included: string[]
          organizer_id: string
          original_language: string
          price_kgs: number
          promoted_until: string | null
          published_at: string | null
          rating_1: number
          rating_2: number
          rating_3: number
          rating_4: number
          rating_5: number
          rejection_codes: string[]
          rejection_reason: string | null
          requirements: string | null
          review_claimed_at: string | null
          review_claimed_by: string | null
          season_months: number[] | null
          short_description: string | null
          slug: string
          start_point: string | null
          status: string
          submitted_at: string | null
          title: string
          top_pick_until: string | null
          total_reviews: number
          updated_at: string
          what_to_bring: string[]
          whatsapp: string | null
        }
        SetofOptions: {
          from: "*"
          to: "tours"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _participants_lists: {
        Args: { _date: string; _departure_id: string; _tour_id: string }
        Returns: Json
      }
      _participants_tour: {
        Args: {
          _t: Omit<
            Database["public"]["Tables"]["tours"]["Row"],
            Database["public"]["Tables"]["tours"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _person: { Args: { _uid: string }; Returns: Json }
      _privacy_json: { Args: { _uid: string }; Returns: Json }
      _push_allowed: { Args: { _uid: string }; Returns: boolean }
      _push_devices_counts: { Args: { _platform: string }; Returns: Json }
      _push_endpoint_ok: { Args: { _endpoint: string }; Returns: boolean }
      _push_enqueue: {
        Args: {
          _category: string
          _data: Json
          _dedupe: string
          _kind: string
          _uid: string
        }
        Returns: boolean
      }
      _push_nobody_to_tell: { Args: { _error: string }; Returns: boolean }
      _push_tour_titles: { Args: { _tour_id: string }; Returns: Json }
      _rate_count: {
        Args: { _action: string; _since: string; _uid: string }
        Returns: number
      }
      _relation: { Args: { _other: string; _viewer: string }; Returns: string }
      _reply_template_clean: {
        Args: { _body: string; _lang: string; _title: string }
        Returns: Record<string, unknown>
      }
      _reply_templates_of: { Args: { _org: string }; Returns: Json }
      _reply_templates_org: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      _section_visibility: {
        Args: { _owner: string; _section: string }
        Returns: string
      }
      _shop_item_to_trash: {
        Args: {
          _i: Omit<
            Database["public"]["Tables"]["shop_items"]["Row"],
            Database["public"]["Tables"]["shop_items"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      _social_notify: {
        Args: {
          _actor: string
          _data?: Json
          _kind: string
          _recipient: string
          _tour?: string
          _trip?: string
        }
        Returns: undefined
      }
      _social_tour: {
        Args: { _lang?: string; _tour_id: string }
        Returns: Json
      }
      _stricter: { Args: { _a: string; _b: string }; Returns: string }
      _team_check_text: { Args: { _body: string }; Returns: undefined }
      _team_inbox_notify: {
        Args: {
          _m: Omit<
            Database["public"]["Tables"]["team_messages"]["Row"],
            Database["public"]["Tables"]["team_messages"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      _team_message_notify: {
        Args: {
          _m: Omit<
            Database["public"]["Tables"]["team_messages"]["Row"],
            Database["public"]["Tables"]["team_messages"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      _team_name: { Args: { _id: string }; Returns: string }
      _team_person: { Args: { _id: string }; Returns: Json }
      _telegram_recipient_gone: { Args: { _error: string }; Returns: boolean }
      _tour_data_check: {
        Args: { _data: Json; _keep_price?: boolean; _photo_owners: string[] }
        Returns: undefined
      }
      _tour_data_write: {
        Args: { _data: Json; _id: string; _keep_price?: boolean }
        Returns: undefined
      }
      _tour_meeting_assert: { Args: { p_tour_id: string }; Returns: undefined }
      _tour_meeting_json: { Args: { p_tour_id: string }; Returns: Json }
      _tour_popularity: {
        Args: Record<PropertyKey, never>
        Returns: {
          clicks: number
          is_popular: boolean
          likes: number
          likes_recent: number
          popular_rank: number
          requests: number
          score: number
          tour_id: string
          views: number
        }[]
      }
      _tour_rejection_codes: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      _tour_review_claim_live: {
        Args: { _at: string; _by: string }
        Returns: boolean
      }
      _tour_review_claimer_name: { Args: { _by: string }; Returns: string }
      _tour_review_snapshot: { Args: { _id: string }; Returns: Json }
      _tour_review_snapshot_take: {
        Args: { _tour_id: string }
        Returns: undefined
      }
      _tour_snapshot: { Args: { _id: string }; Returns: Json }
      _tour_stats_from: { Args: { p_days: number }; Returns: string }
      _tp_completed: {
        Args: {
          _lang: string
          _limit: number
          _offset: number
          _owner: string
          _self: boolean
          _viewer: string
        }
        Returns: Json
      }
      _tp_friends: {
        Args: {
          _limit: number
          _offset: number
          _owner: string
          _viewer: string
        }
        Returns: Json
      }
      _tp_reviews: {
        Args: { _lang: string; _limit: number; _offset: number; _owner: string }
        Returns: Json
      }
      _tp_upcoming: {
        Args: {
          _lang: string
          _limit: number
          _offset: number
          _owner: string
          _self: boolean
          _viewer: string
        }
        Returns: Json
      }
      _tp_wishlist: {
        Args: {
          _lang: string
          _limit: number
          _offset: number
          _owner: string
          _self: boolean
          _viewer: string
        }
        Returns: Json
      }
      _trash_close_trip: {
        Args: {
          _g: Omit<
            Database["public"]["Tables"]["group_trips"]["Row"],
            Database["public"]["Tables"]["group_trips"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      _trash_json: {
        Args: {
          t: Omit<
            Database["public"]["Tables"]["trash"]["Row"],
            Database["public"]["Tables"]["trash"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _trash_kept: {
        Args: { _entity: string; _kind: string }
        Returns: boolean
      }
      _trash_owner: {
        Args: {
          _t: Omit<
            Database["public"]["Tables"]["trash"]["Row"],
            Database["public"]["Tables"]["trash"]["ComputedFields"]
          >
        }
        Returns: string
      }
      _trash_purge: {
        Args: {
          _t: Omit<
            Database["public"]["Tables"]["trash"]["Row"],
            Database["public"]["Tables"]["trash"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      _trash_warn: {
        Args: {
          _t: Omit<
            Database["public"]["Tables"]["trash"]["Row"],
            Database["public"]["Tables"]["trash"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      _trip_booked: {
        Args: {
          _g: Omit<
            Database["public"]["Tables"]["group_trips"]["Row"],
            Database["public"]["Tables"]["group_trips"]["ComputedFields"]
          >
        }
        Returns: number
      }
      _trip_cover: {
        Args: { _trip_id: string; _user_id: string }
        Returns: undefined
      }
      _trip_for_host: {
        Args: { _trip_id: string; _uid: string }
        Returns: {
          booking_id: string | null
          code: string
          created_at: string
          desired_date: string
          host_id: string
          id: string
          note: string | null
          seats: number
          status: string
          tour_id: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "group_trips"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      _trip_join: {
        Args: {
          _g: Omit<
            Database["public"]["Tables"]["group_trips"]["Row"],
            Database["public"]["Tables"]["group_trips"]["ComputedFields"]
          >
          _uid: string
        }
        Returns: Json
      }
      _trip_members_json: {
        Args: {
          _g: Omit<
            Database["public"]["Tables"]["group_trips"]["Row"],
            Database["public"]["Tables"]["group_trips"]["ComputedFields"]
          >
          _viewer: string
        }
        Returns: Json
      }
      _trip_open: {
        Args: {
          _g: Omit<
            Database["public"]["Tables"]["group_trips"]["Row"],
            Database["public"]["Tables"]["group_trips"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      _trip_seat_range: { Args: { _tour_id: string }; Returns: unknown }
      _trip_taken: { Args: { _trip_id: string }; Returns: number }
      _vis_rank: { Args: { _v: string }; Returns: number }
      _worker_urls_fix: { Args: Record<PropertyKey, never>; Returns: number }
      _xp_achievement_take_back: {
        Args: { p_code: string; p_quiet: boolean; p_user: string }
        Returns: undefined
      }
      _xp_apply: {
        Args: {
          p_actor: string
          p_amount: number
          p_comment: string
          p_quiet: boolean
          p_reason_code: string
          p_reverses: number
          p_rule_code: string
          p_source: string
          p_source_ref: string
          p_user: string
        }
        Returns: number
      }
      _xp_auto_deserved: { Args: { p_user: string }; Returns: string[] }
      _xp_auto_earned: {
        Args: { p_user: string }
        Returns: {
          amount: number
          rule_code: string
          source: string
          source_ref: string
        }[]
      }
      _xp_auto_unlock: {
        Args: { p_code: string; p_quiet: boolean; p_user: string }
        Returns: boolean
      }
      _xp_battle_allowed: { Args: { _uid: string }; Returns: boolean }
      _xp_booking_participants: {
        Args: { p_booking: string }
        Returns: string[]
      }
      _xp_booking_users: {
        Args: { p_booking: string; p_tourist: string; p_trip: string }
        Returns: string[]
      }
      _xp_check_list: {
        Args: { p_items: Json; p_keys: string[]; p_max: number }
        Returns: undefined
      }
      _xp_check_reason: {
        Args: { p_comment: string; p_reason_code: string }
        Returns: undefined
      }
      _xp_check_target: { Args: { p_user: string }; Returns: undefined }
      _xp_claim_achievements: {
        Args: {
          p_altitude: number
          p_date: string
          p_kind: string
          p_location: string
          p_place: string
          p_user: string
        }
        Returns: string[]
      }
      _xp_claim_add_photos: {
        Args: {
          p_claim: string
          p_max: number
          p_min: number
          p_photos: Json
          p_uid: string
        }
        Returns: undefined
      }
      _xp_claim_clean_exif: { Args: { p_exif: Json }; Returns: Json }
      _xp_claim_default_xp: {
        Args: { p_altitude: number; p_date: string; p_days: number }
        Returns: number
      }
      _xp_claim_norm: { Args: { p_text: string }; Returns: string }
      _xp_claim_photo_used: { Args: { p_path: string }; Returns: boolean }
      _xp_claim_place_key: {
        Args: { p_location: string; p_place: string }
        Returns: string
      }
      _xp_claim_place_taken: {
        Args: {
          p_claim: string
          p_date: string
          p_location: string
          p_place: string
          p_user: string
          p_with_waiting: boolean
        }
        Returns: boolean
      }
      _xp_claim_winter: { Args: { p_date: string }; Returns: boolean }
      _xp_claims_on: { Args: Record<PropertyKey, never>; Returns: boolean }
      _xp_event_data: {
        Args: {
          _e: Omit<
            Database["public"]["Tables"]["xp_events"]["Row"],
            Database["public"]["Tables"]["xp_events"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      _xp_event_send: {
        Args: {
          _e: Omit<
            Database["public"]["Tables"]["xp_events"]["Row"],
            Database["public"]["Tables"]["xp_events"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      _xp_int: {
        Args: { p_max: number; p_min: number; p_value: Json }
        Returns: number
      }
      _xp_invite_award: {
        Args: { _invitee: string; _inviter: string; _quiet: boolean }
        Returns: undefined
      }
      _xp_invitees_travelled: { Args: { _inviter: string }; Returns: number }
      _xp_league_of: { Args: { p_user: string }; Returns: string }
      _xp_league_visible: {
        Args: { p_user: string; p_viewer: string }
        Returns: boolean
      }
      _xp_missing_marks: {
        Args: { p_since: string }
        Returns: {
          awarded: boolean
          booking_id: string
          marked_by_role: string
        }[]
      }
      _xp_notify_tourist_mark: {
        Args: { p_booking: string }
        Returns: undefined
      }
      _xp_place_tags_for: {
        Args: { p_en: string; p_ky: string; p_ru: string }
        Returns: string[]
      }
      _xp_sync_user: {
        Args: { p_quiet?: boolean; p_user: string }
        Returns: undefined
      }
      _xp_texts: { Args: { p_max: number; p_value: Json }; Returns: Json }
      _xp_tour_facts: {
        Args: { p_tour: string }
        Returns: {
          is_world: boolean
          max_altitude: number
          multiday: boolean
          regions: string[]
          tags: string[]
        }[]
      }
      _xp_tour_facts_json: { Args: { p_tour: string }; Returns: Json }
      _xp_user_tours: {
        Args: { p_user: string }
        Returns: {
          booking_id: string
          desired_date: string
          is_world: boolean
          marked_at: string
          max_altitude: number
          multiday: boolean
          regions: string[]
          tags: string[]
          tour_id: string
        }[]
      }
      about_bool: {
        Args: { _data: Json; _default: boolean; _key: string }
        Returns: boolean
      }
      about_deadline: {
        Args: { _date: string; _precision: string }
        Returns: string
      }
      about_hiring_url_ok: { Args: { _url: string }; Returns: boolean }
      about_instagram_ok: { Args: { _url: string }; Returns: boolean }
      about_linkedin_ok: { Args: { _url: string }; Returns: boolean }
      about_promises: {
        Args: Record<PropertyKey, never>
        Returns: {
          kept: number
          total: number
        }[]
      }
      about_public_settings: {
        Args: Record<PropertyKey, never>
        Returns: {
          founder_member_id: string | null
          founder_quote_en: string | null
          founder_quote_ky: string | null
          founder_quote_ru: string | null
          founder_story_en: string | null
          founder_story_ky: string | null
          founder_story_ru: string | null
          hero_badge_en: string | null
          hero_badge_ky: string | null
          hero_badge_ru: string | null
          hero_image_alt_en: string | null
          hero_image_alt_ky: string | null
          hero_image_alt_ru: string | null
          hero_image_url: string | null
          hero_lead_en: string | null
          hero_lead_ky: string | null
          hero_lead_ru: string | null
          hero_title_en: string | null
          hero_title_ky: string | null
          hero_title_ru: string | null
          hiring_enabled: boolean
          hiring_text_en: string | null
          hiring_text_ky: string | null
          hiring_text_ru: string | null
          hiring_url: string | null
          id: boolean
          investor_deck_public: boolean
          investor_deck_url: string | null
          investor_email: string | null
          investor_enabled: boolean
          investor_metrics: NonNullable<Json>
          investor_text_en: string | null
          investor_text_ky: string | null
          investor_text_ru: string | null
          investor_title_en: string | null
          investor_title_ky: string | null
          investor_title_ru: string | null
          mission_en: string | null
          mission_ky: string | null
          mission_ru: string | null
          mission_title_en: string | null
          mission_title_ky: string | null
          mission_title_ru: string | null
          roadmap_lead_en: string | null
          roadmap_lead_ky: string | null
          roadmap_lead_ru: string | null
          roadmap_title_en: string | null
          roadmap_title_ky: string | null
          roadmap_title_ru: string | null
          stats_enabled: boolean
          stats_min: number
          summit_en: string | null
          summit_ky: string | null
          summit_ru: string | null
          updated_at: string
          value_cards: NonNullable<Json>
        }[]
        SetofOptions: {
          from: "*"
          to: "about_settings"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      about_public_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          organizers: number
          regions: number
          tours: number
        }[]
      }
      about_text: {
        Args: { _data: Json; _key: string; _max: number }
        Returns: string
      }
      add_contest_comment: {
        Args: { p_entry_id: string; p_text: string }
        Returns: string
      }
      add_xp_claim_info: {
        Args: { p_claim: string; p_photos: Json; p_text: string }
        Returns: undefined
      }
      admin_annul_votes: {
        Args: {
          p_contest_id: string
          p_entry_id?: string
          p_reason?: string
          p_user_id?: string
        }
        Returns: number
      }
      admin_audit_admins: {
        Args: Record<PropertyKey, never>
        Returns: {
          email: string
          id: string
          is_admin: boolean
          is_moderator: boolean
          name: string
        }[]
      }
      admin_ban_from_contests: {
        Args: { p_reason?: string; p_until: string; p_user_id: string }
        Returns: undefined
      }
      admin_battle_recalc_season: {
        Args: { p_season: string }
        Returns: undefined
      }
      admin_battle_save_season: {
        Args: {
          p_ends_at: string
          p_id: string
          p_names: Json
          p_starts_at: string
        }
        Returns: string
      }
      admin_battle_seasons: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_change_booking_status: {
        Args: { _booking_id: string; _comment: string; _new_status: string }
        Returns: undefined
      }
      admin_close_contest_voting: {
        Args: { p_contest_id: string }
        Returns: undefined
      }
      admin_contest_comments: { Args: { p_contest_id: string }; Returns: Json }
      admin_contest_entries: { Args: { p_contest_id: string }; Returns: Json }
      admin_contest_export: {
        Args: { p_contest_id: string }
        Returns: {
          author_id: string
          author_name: string
          counted_comments_count: number
          created_at: string
          email: string
          entry_id: string
          instagram_handle: string
          instagram_post_url: string
          is_audience_award: boolean
          jury_score: number
          likes_count: number
          location: string
          photo: string
          place: number
          score: number
          status: string
          title: string
        }[]
      }
      admin_contest_suspicious: {
        Args: { p_contest_id: string }
        Returns: Json
      }
      admin_contest_voters: {
        Args: {
          p_contest_id: string
          p_entry_id?: string
          p_user_ids?: string[]
        }
        Returns: Json
      }
      admin_delete_about_member: { Args: { p_id: string }; Returns: string }
      admin_delete_about_roadmap_item: {
        Args: { p_id: string }
        Returns: undefined
      }
      admin_delete_hero_media: { Args: { p_id: string }; Returns: Json }
      admin_delete_hike_guide: { Args: { p_id: string }; Returns: string[] }
      admin_delete_partner: { Args: { p_id: string }; Returns: string }
      admin_delete_shop_item: { Args: { p_id: string }; Returns: string[] }
      admin_delete_tour: { Args: { _tour_id: string }; Returns: undefined }
      admin_delete_tutorial: { Args: { p_id: string }; Returns: string[] }
      admin_dismiss_report: { Args: { _report_id: string }; Returns: undefined }
      admin_esim_cancel: {
        Args: { p_id: string; p_note?: string }
        Returns: undefined
      }
      admin_esim_league_discount: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_esim_mark_paid: {
        Args: { p_id: string; p_note?: string }
        Returns: undefined
      }
      admin_esim_mark_refunded: {
        Args: { p_id: string; p_note?: string }
        Returns: undefined
      }
      admin_esim_order_discounts: { Args: { p_ids: string[] }; Returns: Json }
      admin_esim_orders: {
        Args: {
          p_filter?: string
          p_limit?: number
          p_offset?: number
          p_search?: string
        }
        Returns: Json
      }
      admin_esim_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_esim_refresh: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      admin_esim_resend: { Args: { p_id: string }; Returns: undefined }
      admin_esim_resume: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      admin_esim_save_settings: { Args: { p_data: Json }; Returns: undefined }
      admin_esim_set_league_discount: {
        Args: { p_enabled: boolean }
        Returns: boolean
      }
      admin_esim_waiting: { Args: Record<PropertyKey, never>; Returns: number }
      admin_funnel: {
        Args: { p_from: string; p_group: string; p_to: string }
        Returns: {
          accepted: number
          answered: number
          bookings: number
          cancelled: number
          clicks: number
          completed: number
          group_key: string
          group_label: string
          rejected: number
          response_hours: number
          views: number
          whatsapp: number
        }[]
      }
      admin_health: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_hike_guides: {
        Args: Record<PropertyKey, never>
        Returns: {
          body_en: NonNullable<Json>
          body_ky: NonNullable<Json>
          body_ru: NonNullable<Json>
          category: string
          cover_url: string | null
          created_at: string
          id: string
          is_published: boolean
          reviewed_by: string | null
          slug: string
          sort_order: number
          summary_en: string | null
          summary_ky: string | null
          summary_ru: string | null
          title_en: string | null
          title_ky: string | null
          title_ru: string
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "hike_guides"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      admin_i18n_reference_check: {
        Args: Record<PropertyKey, never>
        Returns: {
          id: string
          kind: string
          name_en: string
          name_ru: string
          problem: string
        }[]
      }
      admin_legal_notice_stats: { Args: { p_edition: string }; Returns: Json }
      admin_list_audit_log: {
        Args: {
          _action?: string
          _admin_id?: string
          _date_from?: string
          _date_to?: string
          _limit?: number
          _offset?: number
        }
        Returns: {
          action: string
          admin_email: string
          admin_id: string
          admin_name: string
          created_at: string
          entity: string
          entity_id: string
          entity_label: string
          id: string
          new_value: Json
          old_value: Json
          total_count: number
        }[]
      }
      admin_list_bookings: {
        Args: {
          _date_from?: string
          _date_to?: string
          _limit?: number
          _offset?: number
          _search?: string
          _status?: string
          _tour_id?: string
          _unanswered_hours?: number
        }
        Returns: {
          cancel_reason: string
          comment: string
          contact_email: string
          contact_name: string
          contact_phone: string
          created_at: string
          desired_date: string
          id: string
          organizer_name: string
          participants_count: number
          price_kgs: number
          status: string
          status_changed_at: string
          total_count: number
          tour_id: string
          tour_slug: string
          tour_title: string
        }[]
      }
      admin_list_category_photos: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_list_contests: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_list_review_reports: {
        Args: { _limit?: number; _offset?: number; _status?: string }
        Returns: {
          author_name: string
          comment: string
          created_at: string
          id: string
          reason: string
          reporter_email: string
          reporter_name: string
          review_created_at: string
          review_id: string
          review_rating: number
          review_status: string
          review_text: string
          status: string
          total_count: number
          tour_id: string
          tour_title: string
        }[]
      }
      admin_list_reviews: {
        Args: {
          _limit?: number
          _offset?: number
          _search?: string
          _status?: string
        }
        Returns: {
          author_email: string
          author_name: string
          created_at: string
          id: string
          organizer_name: string
          organizer_reply: string
          rating: number
          reports_new: number
          status: string
          text: string
          total_count: number
          tour_id: string
          tour_title: string
        }[]
      }
      admin_list_tours: {
        Args: {
          _edited_only?: boolean
          _limit?: number
          _offset?: number
          _organizer_id?: string
          _region_id?: string
          _search?: string
          _status?: string
        }
        Returns: {
          admin_hidden_reason: string
          cover_url: string
          created_at: string
          deleted_at: string
          edited_after_review: boolean
          id: string
          organizer_active: boolean
          organizer_id: string
          organizer_name: string
          price_kgs: number
          published_at: string
          regions: string[]
          rejection_reason: string
          review_claimed_at: string
          review_claimed_by: string
          review_claimed_by_name: string
          slug: string
          status: string
          submitted_at: string
          title: string
          total_count: number
          updated_at: string
        }[]
      }
      admin_list_users: {
        Args: {
          _limit?: number
          _offset?: number
          _role?: string
          _search?: string
          _status?: string
        }
        Returns: {
          created_at: string
          email: string
          email_confirmed: boolean
          id: string
          is_moderator: boolean
          last_sign_in_at: string
          name: string
          organizer_id: string
          organizer_name: string
          role: string
          status: string
          total_count: number
        }[]
      }
      admin_mark_tour_reviewed: {
        Args: { _tour_id: string }
        Returns: undefined
      }
      admin_moderate_comment: {
        Args: { p_action: string; p_comment_id: string }
        Returns: undefined
      }
      admin_moderate_entry: {
        Args: { p_action: string; p_entry_id: string; p_reason?: string }
        Returns: undefined
      }
      admin_open_contest_entries: {
        Args: { p_contest_id: string }
        Returns: undefined
      }
      admin_overview_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          admins: number
          blocked_users: number
          bookings_accepted: number
          bookings_cancelled: number
          bookings_completed: number
          bookings_new: number
          bookings_rejected: number
          edited_tours: number
          organizers: number
          pending_tours: number
          published_tours: number
          reports_new: number
          reviews_hidden: number
          reviews_published: number
          tourists: number
        }[]
      }
      admin_preview_results: { Args: { p_contest_id: string }; Returns: Json }
      admin_publish_hike_guide: {
        Args: { p_id: string; p_on: boolean }
        Returns: boolean
      }
      admin_publish_results: { Args: { p_contest_id: string }; Returns: Json }
      admin_publish_tour: { Args: { _tour_id: string }; Returns: undefined }
      admin_push_devices_health: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_recalculate_contest: {
        Args: { p_contest_id: string }
        Returns: undefined
      }
      admin_reject_tour: {
        Args: { _reason: string; _tour_id: string }
        Returns: undefined
      }
      admin_reject_tour_v2: {
        Args: { _codes: string[]; _reason?: string; _tour_id: string }
        Returns: undefined
      }
      admin_reorder_about_members: {
        Args: { p_ids: string[] }
        Returns: undefined
      }
      admin_reorder_hike_guides: {
        Args: { p_category: string; p_ids: string[] }
        Returns: undefined
      }
      admin_reorder_partners: { Args: { p_ids: string[] }; Returns: undefined }
      admin_reorder_tutorials: { Args: { p_ids: string[] }; Returns: undefined }
      admin_resolve_report: {
        Args: { p_report_id: string }
        Returns: undefined
      }
      admin_restore_votes: {
        Args: {
          p_contest_id: string
          p_entry_id?: string
          p_reason?: string
          p_user_id?: string
        }
        Returns: number
      }
      admin_save_about_member: {
        Args: { p_data: Json; p_id: string }
        Returns: string
      }
      admin_save_about_roadmap_item: {
        Args: { p_data: Json; p_id: string }
        Returns: string
      }
      admin_save_about_settings: { Args: { p_data: Json }; Returns: undefined }
      admin_save_category: {
        Args: {
          _icon: string
          _id: string
          _is_active: boolean
          _name_en: string
          _name_ru: string
          _sort_order: number
        }
        Returns: string
      }
      admin_save_hike_guide: {
        Args: { p_data: Json; p_id: string }
        Returns: string
      }
      admin_save_home_hero: { Args: { p_data: Json }; Returns: undefined }
      admin_save_location: {
        Args: {
          _id: string
          _name_en: string
          _name_ru: string
          _region_id: string
          _synonyms: string[]
        }
        Returns: string
      }
      admin_save_partner: {
        Args: { p_data: Json; p_id: string }
        Returns: string
      }
      admin_save_region: {
        Args: { _id: string; _name_en: string; _name_ru: string }
        Returns: string
      }
      admin_save_share_preview: { Args: { p_data: Json }; Returns: Json }
      admin_save_shop_category: {
        Args: { p_data: Json; p_id: string }
        Returns: string
      }
      admin_save_shop_item: {
        Args: { p_data: Json; p_id: string }
        Returns: string
      }
      admin_save_shop_seller: {
        Args: { p_data: Json; p_id: string }
        Returns: string
      }
      admin_save_tour: {
        Args: { _data: Json; _note?: string; _tour_id: string }
        Returns: Json
      }
      admin_save_tutorial: {
        Args: { p_data: Json; p_id: string }
        Returns: string
      }
      admin_send_legal_notice: { Args: { p_edition: string }; Returns: number }
      admin_set_active_hero_media: {
        Args: { p_id: string }
        Returns: undefined
      }
      admin_set_admin: {
        Args: { user_id: string; value: boolean }
        Returns: undefined
      }
      admin_set_contest_status: {
        Args: { p_contest_id: string; p_reason?: string; p_status: string }
        Returns: undefined
      }
      admin_set_investors_link: { Args: { p_on: boolean }; Returns: boolean }
      admin_set_jury_score: {
        Args: { p_entry_id: string; p_score: number }
        Returns: undefined
      }
      admin_set_location_point: {
        Args: { _altitude: number; _id: string; _lat: number; _lng: number }
        Returns: undefined
      }
      admin_set_moderator: {
        Args: { user_id: string; value: boolean }
        Returns: undefined
      }
      admin_set_places: {
        Args: {
          p_audience_entry_id?: string
          p_contest_id: string
          p_places: Json
        }
        Returns: undefined
      }
      admin_set_review_hidden: {
        Args: { _comment?: string; _hidden: boolean; _review_id: string }
        Returns: undefined
      }
      admin_set_shop_request_status: {
        Args: { p_id: string; p_note?: string; p_status: string }
        Returns: undefined
      }
      admin_set_site_flag: {
        Args: { p_key: string; p_on: boolean }
        Returns: boolean
      }
      admin_set_site_flag_rollout: {
        Args: {
          p_audience: string
          p_key: string
          p_langs: string[]
          p_percent: number
        }
        Returns: Json
      }
      admin_set_tour_editor: {
        Args: { user_id: string; value: boolean }
        Returns: undefined
      }
      admin_set_tour_hidden: {
        Args: { _hidden: boolean; _reason?: string; _tour_id: string }
        Returns: undefined
      }
      admin_set_user_status: {
        Args: { _reason?: string; _status: string; _user_id: string }
        Returns: undefined
      }
      admin_shop_new_count: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      admin_shop_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_shop_requests: { Args: { p_status?: string }; Returns: Json }
      admin_unused_site_media: { Args: { p_urls: string[] }; Returns: string[] }
      admin_update_category_cover: {
        Args: {
          p_alt_en: string
          p_alt_ru: string
          p_category_id: string
          p_focal_x: number
          p_focal_y: number
          p_url: string
        }
        Returns: Json
      }
      admin_upsert_contest: { Args: { p_data: Json }; Returns: string }
      admin_upsert_hero_media: { Args: { p_data: Json }; Returns: string }
      admin_xp_events_health: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      admin_xp_save_achievements: { Args: { p_items: Json }; Returns: Json }
      admin_xp_save_battle_regions: { Args: { p_items: Json }; Returns: Json }
      admin_xp_save_leagues: {
        Args: { p_dry_run?: boolean; p_leagues: Json }
        Returns: Json
      }
      admin_xp_save_rules: { Args: { p_rules: Json }; Returns: Json }
      admin_xp_settings: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_xp_summary: { Args: Record<PropertyKey, never>; Returns: Json }
      app_errors_purge: { Args: Record<PropertyKey, never>; Returns: number }
      apple_revocations_claim: {
        Args: { p_limit?: number }
        Returns: {
          client_id: string
          id: number
          refresh_token: string
        }[]
      }
      apple_revocations_mark: {
        Args: { p_error?: string; p_id: number; p_ok: boolean }
        Returns: undefined
      }
      apple_revoke_kick: { Args: Record<PropertyKey, never>; Returns: string }
      apple_token_save: {
        Args: {
          p_client_id: string
          p_refresh_token: string
          p_user_id: string
        }
        Returns: undefined
      }
      apply_category_order: {
        Args: Record<PropertyKey, never>
        Returns: {
          category: string
          pos: number
          wanted: string
        }[]
      }
      approve_trip_member: {
        Args: { p_approve: boolean; p_trip_id: string; p_user_id: string }
        Returns: Json
      }
      assert_active_user: { Args: Record<PropertyKey, never>; Returns: string }
      assert_admin: { Args: Record<PropertyKey, never>; Returns: string }
      assert_moderator: { Args: Record<PropertyKey, never>; Returns: string }
      battle_change_region: { Args: { p_region: string }; Returns: undefined }
      battle_close_seasons: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      battle_join: {
        Args: {
          p_city: string
          p_region: string
          p_show_city: boolean
          p_show_in_ranking: boolean
        }
        Returns: undefined
      }
      battle_leave: { Args: Record<PropertyKey, never>; Returns: undefined }
      battle_season_ending: { Args: { p_now?: string }; Returns: number }
      battle_track_places: { Args: Record<PropertyKey, never>; Returns: number }
      battle_update_visibility: {
        Args: { p_show_city: boolean; p_show_in_ranking: boolean }
        Returns: undefined
      }
      become_organizer: {
        Args: {
          city?: string
          description?: string
          display_name: string
          logo_url?: string
          phone?: string
          region_id?: string
          telegram?: string
          type?: string
          whatsapp?: string
        }
        Returns: string
      }
      block_user: { Args: { other: string }; Returns: undefined }
      book_departure: {
        Args: {
          comment: string
          contact_email: string
          contact_name: string
          contact_phone: string
          p_departure_id: string
          participants_count: number
        }
        Returns: string
      }
      booking_chat: { Args: { p_booking: string }; Returns: Json }
      booking_chat_read: { Args: { p_booking: string }; Returns: undefined }
      booking_email_of: { Args: { _user_id: string }; Returns: string }
      booking_emails_claim: {
        Args: {
          p_hotels?: boolean
          p_limit?: number
          p_reminders?: boolean
          p_tours?: boolean
          p_xp_marks?: boolean
        }
        Returns: Json
      }
      booking_emails_kick: { Args: Record<PropertyKey, never>; Returns: string }
      booking_emails_mark: {
        Args: {
          p_error?: string
          p_id: string
          p_ok: boolean
          p_provider_id?: string
        }
        Returns: undefined
      }
      booking_emails_mark_run: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      booking_emails_ping: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      booking_notify: {
        Args: {
          _booking_id: string
          _data: Json
          _email: string
          _kind: string
          _lang: string
          _user_id: string
        }
        Returns: undefined
      }
      booking_nudges: { Args: Record<PropertyKey, never>; Returns: Json }
      can_see: {
        Args: { owner: string; viewer: string; visibility: string }
        Returns: boolean
      }
      cancel_friend_request: { Args: { other: string }; Returns: undefined }
      cancel_group_trip: {
        Args: { p_reason?: string; p_trip_id: string }
        Returns: undefined
      }
      cancel_hotel_request: { Args: { p_id: string }; Returns: undefined }
      cancel_shop_request: { Args: { p_id: string }; Returns: undefined }
      category_photo: {
        Args: {
          _c: Omit<
            Database["public"]["Tables"]["categories"]["Row"],
            Database["public"]["Tables"]["categories"]["ComputedFields"]
          >
          _lang: string
        }
        Returns: Json
      }
      cc_migration_marks: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      change_booking_status: {
        Args: { booking_id: string; new_status: string; reason?: string }
        Returns: undefined
      }
      chat_reports_from: { Args: Record<PropertyKey, never>; Returns: string }
      check_reference_names: {
        Args: { _name_en: string; _name_ru: string }
        Returns: undefined
      }
      collection_tour_ids: {
        Args: {
          _activities: string[]
          _all_inclusive: boolean
          _continents: string[]
          _countries: string[]
          _flight: boolean
        }
        Returns: string[]
      }
      complete_social_onboarding: {
        Args: {
          p_completed?: string
          p_friends_list?: string
          p_reviews?: string
          p_upcoming?: string
          p_who_can_add?: string
          p_wishlist?: string
        }
        Returns: Json
      }
      contest_advance_stages: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      contest_card: {
        Args: {
          _c: Omit<
            Database["public"]["Tables"]["contests"]["Row"],
            Database["public"]["Tables"]["contests"]["ComputedFields"]
          >
          _lang: string
        }
        Returns: Json
      }
      contest_compute_results: {
        Args: {
          _c: Omit<
            Database["public"]["Tables"]["contests"]["Row"],
            Database["public"]["Tables"]["contests"]["ComputedFields"]
          >
        }
        Returns: {
          entry_id: string
          is_audience_award: boolean
          place: number
        }[]
      }
      contest_counts_public: {
        Args: {
          _c: Omit<
            Database["public"]["Tables"]["contests"]["Row"],
            Database["public"]["Tables"]["contests"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      contest_emails_claim: { Args: { p_limit?: number }; Returns: Json }
      contest_emails_enqueue: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      contest_emails_kick: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      contest_emails_mark: {
        Args: {
          p_error?: string
          p_id: string
          p_ok: boolean
          p_provider_id?: string
        }
        Returns: undefined
      }
      contest_emails_mark_run: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      contest_entries_open: {
        Args: {
          _c: Omit<
            Database["public"]["Tables"]["contests"]["Row"],
            Database["public"]["Tables"]["contests"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      contest_entry_json: {
        Args: {
          _c: Omit<
            Database["public"]["Tables"]["contests"]["Row"],
            Database["public"]["Tables"]["contests"]["ComputedFields"]
          >
          _e: Omit<
            Database["public"]["Tables"]["contest_entries"]["Row"],
            Database["public"]["Tables"]["contest_entries"]["ComputedFields"]
          >
          _lang: string
        }
        Returns: Json
      }
      contest_entry_order: {
        Args: {
          _c: Omit<
            Database["public"]["Tables"]["contests"]["Row"],
            Database["public"]["Tables"]["contests"]["ComputedFields"]
          >
          _seed: number
          _sort: string
        }
        Returns: {
          entry_id: string
          pos: number
        }[]
      }
      contest_is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      contest_is_visible: { Args: { _contest_id: string }; Returns: boolean }
      contest_news_unsubscribe: { Args: { p_token: string }; Returns: boolean }
      contest_photo_used: { Args: { _path: string }; Returns: boolean }
      contest_raise: {
        Args: { _code: string; _detail?: string }
        Returns: undefined
      }
      contest_ranking: {
        Args: { _contest_id: string; _mode: string }
        Returns: {
          entry_id: string
          rank: number
        }[]
      }
      contest_recalc_entries: {
        Args: { _entry_ids: string[] }
        Returns: undefined
      }
      contest_recalculate: { Args: { _contest_id: string }; Returns: undefined }
      contest_recount_comments: {
        Args: { _entry_ids: string[]; _user_id?: string }
        Returns: undefined
      }
      contest_results_json: {
        Args: {
          _c: Omit<
            Database["public"]["Tables"]["contests"]["Row"],
            Database["public"]["Tables"]["contests"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      contest_submit_block_reason: {
        Args: {
          _c: Omit<
            Database["public"]["Tables"]["contests"]["Row"],
            Database["public"]["Tables"]["contests"]["ComputedFields"]
          >
          _uid: string
        }
        Returns: string
      }
      contest_texts: {
        Args: {
          _c: Omit<
            Database["public"]["Tables"]["contests"]["Row"],
            Database["public"]["Tables"]["contests"]["ComputedFields"]
          >
          _lang: string
        }
        Returns: Json
      }
      contest_voting_open: {
        Args: {
          _c: Omit<
            Database["public"]["Tables"]["contests"]["Row"],
            Database["public"]["Tables"]["contests"]["ComputedFields"]
          >
        }
        Returns: boolean
      }
      contests_demo_translate: {
        Args: { _contest_id: string }
        Returns: undefined
      }
      contests_seed_demo: { Args: Record<PropertyKey, never>; Returns: Json }
      create_booking: {
        Args: {
          comment: string
          contact_email: string
          contact_name: string
          contact_phone: string
          desired_date: string
          participants_count: number
          tour_id: string
        }
        Returns: string
      }
      create_group_trip: {
        Args: {
          p_desired_date?: string
          p_from_booking?: string
          p_note?: string
          p_seats?: number
          p_tour_id: string
        }
        Returns: Json
      }
      create_review: {
        Args: { booking_id: string; rating: number; text: string }
        Returns: string
      }
      create_telegram_link_token: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      current_organizer_id: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      delete_contest_comment: {
        Args: { p_comment_id: string }
        Returns: undefined
      }
      delete_own_account: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      delete_push_subscription: { Args: { p_endpoint: string }; Returns: Json }
      delete_reply_template: { Args: { p_id: string }; Returns: undefined }
      delete_tour_translation: {
        Args: { p_lang: string; p_tour_id: string }
        Returns: boolean
      }
      duplicate_tour: { Args: { _tour_id: string }; Returns: string }
      edit_contest_comment: {
        Args: { p_comment_id: string; p_text: string }
        Returns: undefined
      }
      esim_alert: {
        Args: { _data: Json; _key: string; _kind: string; _order_id: string }
        Returns: undefined
      }
      esim_cancel_order: { Args: { p_id: string }; Returns: undefined }
      esim_claim_orders: { Args: { p_limit?: number }; Returns: Json }
      esim_create_order: { Args: { p_package_id: string }; Returns: string }
      esim_customer_price: { Args: { _cost: number }; Returns: number }
      esim_decimal: { Args: { _v: string }; Returns: number }
      esim_destinations: { Args: Record<PropertyKey, never>; Returns: Json }
      esim_emails_claim: { Args: { p_limit?: number }; Returns: Json }
      esim_emails_mark: {
        Args: {
          p_error?: string
          p_id: string
          p_ok: boolean
          p_provider_id?: string
        }
        Returns: undefined
      }
      esim_mark_run: { Args: Record<PropertyKey, never>; Returns: undefined }
      esim_notify_buyer: {
        Args: {
          _kind: string
          _o: Omit<
            Database["public"]["Tables"]["esim_orders"]["Row"],
            Database["public"]["Tables"]["esim_orders"]["ComputedFields"]
          >
        }
        Returns: undefined
      }
      esim_order_brief: {
        Args: {
          _o: Omit<
            Database["public"]["Tables"]["esim_orders"]["Row"],
            Database["public"]["Tables"]["esim_orders"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      esim_order_event: {
        Args: { p_data?: Json; p_event: string; p_id: string; p_install?: Json }
        Returns: string
      }
      esim_package_row: {
        Args: { _i: Json }
        Returns: {
          activation_type: string | null
          code: string
          cost_usd: number
          covered_country_codes: string[]
          created_at: string
          currency: string
          data_allowance_type: string
          data_volume_bytes: number | null
          destination_code: string
          fup_policy: string | null
          id: string
          in_catalog: boolean
          ip_location: string | null
          is_available: boolean
          is_refundable: boolean | null
          name: string
          network_types: string | null
          networks: Json | null
          receives_sms: boolean | null
          synced_at: string
          unused_validity_days: number | null
          validity_days: number | null
        }
        SetofOptions: {
          from: "*"
          to: "esim_packages"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      esim_packages_for: { Args: { p_code: string }; Returns: Json }
      esim_pause: { Args: { p_reason: string }; Returns: undefined }
      esim_poll_delay: { Args: { _polls: number }; Returns: string }
      esim_save_balance: {
        Args: { p_account: Json; p_operations?: Json }
        Returns: undefined
      }
      esim_save_packages: {
        Args: { p_full?: boolean; p_items: Json }
        Returns: number
      }
      esim_time: { Args: { _v: string }; Returns: string }
      esim_worker_kick: { Args: Record<PropertyKey, never>; Returns: string }
      esim_worker_ping: { Args: Record<PropertyKey, never>; Returns: boolean }
      esim_worker_state: { Args: Record<PropertyKey, never>; Returns: Json }
      friend_chat: { Args: { p_username: string }; Returns: Json }
      friend_chat_read: { Args: { p_username: string }; Returns: undefined }
      friend_suggestions: { Args: { p_lang?: string }; Returns: Json }
      friends_feed: {
        Args: { p_before?: string; p_lang?: string }
        Returns: Json
      }
      friends_wanting: { Args: { p_tour_ids: string[] }; Returns: Json }
      game_finish: {
        Args: {
          p_coins: number
          p_metres: number
          p_points: number
          p_run: string
          p_seconds: number
        }
        Returns: Json
      }
      game_finish_otara: {
        Args: {
          p_place: number
          p_points: number
          p_run: string
          p_seconds: number
          p_sheep: number
          p_taken: number
        }
        Returns: Json
      }
      game_start: { Args: { p_game: string }; Returns: string }
      get_achievement_page: {
        Args: { p_code: string; p_lang?: string; p_username: string }
        Returns: Json
      }
      get_active_contest_banner: { Args: { p_lang?: string }; Returns: Json }
      get_battle: {
        Args: { p_region?: string; p_season_id?: string }
        Returns: Json
      }
      get_battle_feed: { Args: Record<PropertyKey, never>; Returns: Json }
      get_contest_entries: {
        Args: {
          p_contest_id: string
          p_lang?: string
          p_limit?: number
          p_offset?: number
          p_seed?: number
          p_sort?: string
        }
        Returns: Json
      }
      get_contest_entry: {
        Args: {
          p_entry_id: string
          p_lang?: string
          p_seed?: number
          p_sort?: string
        }
        Returns: Json
      }
      get_contest_page: {
        Args: { p_lang?: string; p_slug: string }
        Returns: Json
      }
      get_contests: {
        Args: { p_filter?: string; p_lang?: string }
        Returns: Json
      }
      get_entry_comments: {
        Args: { p_entry_id: string; p_limit?: number; p_offset?: number }
        Returns: Json
      }
      get_featured: { Args: Record<PropertyKey, never>; Returns: Json }
      get_group_trip: {
        Args: { p_code: string; p_lang?: string }
        Returns: Json
      }
      get_hero_data: { Args: { p_lang?: string }; Returns: Json }
      get_hike_guides: {
        Args: { p_lang?: string; p_since?: string }
        Returns: Json
      }
      get_home_feed: { Args: { p_lang?: string }; Returns: Json }
      get_home_page: { Args: { p_lang?: string }; Returns: Json }
      get_hotel: {
        Args: {
          p_check_in?: string
          p_check_out?: string
          p_lang?: string
          p_slug: string
        }
        Returns: Json
      }
      get_hotels: {
        Args: {
          p_check_in?: string
          p_check_out?: string
          p_guests?: number
          p_kind?: string
          p_lang?: string
          p_limit?: number
          p_max_price?: number
          p_offset?: number
          p_region?: string
        }
        Returns: Json
      }
      get_live_feed: {
        Args: { p_lang?: string; p_limit?: number }
        Returns: Json
      }
      get_my_contest_entries: { Args: { p_lang?: string }; Returns: Json }
      get_my_organizer_profile: {
        Args: Record<PropertyKey, never>
        Returns: {
          average_rating: number
          city: string | null
          completed_tours_count: number
          created_at: string
          description: string | null
          display_name: string
          facebook: string | null
          id: string
          instagram: string | null
          is_demo: boolean
          logo_url: string | null
          original_language: string
          phone: string | null
          public_whatsapp: string | null
          rating_1: number
          rating_2: number
          rating_3: number
          rating_4: number
          rating_5: number
          region_id: string | null
          slug: string
          subscription_plan: string
          telegram: string | null
          tiktok: string | null
          total_reviews: number
          type: string
          updated_at: string
          user_id: string
          website: string | null
          whatsapp: string | null
          whatsapp_public: boolean
        }[]
        SetofOptions: {
          from: "*"
          to: "organizer_profiles"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_my_xp: { Args: Record<PropertyKey, never>; Returns: Json }
      get_organizer_page: {
        Args: { p_lang?: string; p_reviews_limit?: number; p_slug: string }
        Returns: Json
      }
      get_review_leagues: { Args: { p_reviews: string[] }; Returns: Json }
      get_shop_home: { Args: { p_lang?: string }; Returns: Json }
      get_shop_item: {
        Args: { p_item_slug: string; p_lang?: string; p_seller_slug: string }
        Returns: Json
      }
      get_shop_seller: {
        Args: { p_lang?: string; p_slug: string }
        Returns: Json
      }
      get_similar_tours: {
        Args: { p_lang?: string; p_limit?: number; p_tour_id: string }
        Returns: Database["public"]["CompositeTypes"]["tour_card"][]
        SetofOptions: {
          from: "*"
          to: "tour_card"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_site_flags: { Args: Record<PropertyKey, never>; Returns: Json }
      get_tour_cards: {
        Args: { p_ids?: string[]; p_lang?: string }
        Returns: Database["public"]["CompositeTypes"]["tour_card"][]
        SetofOptions: {
          from: "*"
          to: "tour_card"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_tour_departures: { Args: { p_tour_id: string }; Returns: Json }
      get_tour_league_discount: { Args: { p_tour: string }; Returns: Json }
      get_tour_meeting: { Args: { p_tour_id: string }; Returns: Json }
      get_tour_page: {
        Args: { p_lang?: string; p_slug: string }
        Returns: Json
      }
      get_traveller_profile: {
        Args: { p_lang?: string; p_preview?: boolean; p_username: string }
        Returns: Json
      }
      get_traveller_section: {
        Args: {
          p_cursor?: string
          p_lang?: string
          p_section: string
          p_username: string
        }
        Returns: Json
      }
      get_traveller_xp: { Args: { p_user: string }; Returns: Json }
      get_world_collections: { Args: { p_lang?: string }; Returns: Json }
      get_world_reference: { Args: { p_lang?: string }; Returns: Json }
      get_xp_catalog: { Args: Record<PropertyKey, never>; Returns: Json }
      get_xp_leagues: { Args: { p_users: string[] }; Returns: Json }
      hike_guide_assert_publishable: {
        Args: { _body_ru: Json; _category: string; _reviewed_by: string }
        Returns: undefined
      }
      hike_guide_body: { Args: { _data: Json; _key: string }; Returns: Json }
      hike_guide_now: { Args: Record<PropertyKey, never>; Returns: string }
      hike_guide_text: {
        Args: { _data: Json; _key: string; _max: number }
        Returns: string
      }
      home_social_strip: { Args: { p_lang?: string }; Returns: Json }
      host_answer_hotel_request: {
        Args: { p_id: string; p_message?: string; p_status: string }
        Returns: undefined
      }
      host_delete_hotel: { Args: { p_id: string }; Returns: undefined }
      host_delete_hotel_unit: { Args: { p_id: string }; Returns: undefined }
      host_delete_unit_price: { Args: { p_id: string }; Returns: undefined }
      host_hotel: { Args: { p_id: string }; Returns: Json }
      host_hotel_requests: {
        Args: { p_host?: string; p_status?: string }
        Returns: Json
      }
      host_hotel_reviews: { Args: { p_host?: string }; Returns: Json }
      host_hotels: { Args: { p_host?: string }; Returns: Json }
      host_reply_hotel_review: {
        Args: { p_id: string; p_reply: string }
        Returns: undefined
      }
      host_save_hotel: {
        Args: { p: Json; p_host?: string; p_id: string }
        Returns: Json
      }
      host_save_hotel_host: { Args: { p: Json }; Returns: undefined }
      host_save_hotel_unit: {
        Args: { p: Json; p_hotel: string; p_id: string }
        Returns: Json
      }
      host_save_unit_price: {
        Args: {
          p_from: string
          p_id: string
          p_price: number
          p_to: string
          p_unit: string
        }
        Returns: string
      }
      host_set_hotel_active: {
        Args: { p_active: boolean; p_id: string }
        Returns: undefined
      }
      host_set_unit_blocks: {
        Args: { p_days: string[]; p_quantity: number; p_unit: string }
        Returns: undefined
      }
      host_submit_hotel: { Args: { p_id: string }; Returns: undefined }
      host_unit_calendar: {
        Args: { p_from: string; p_to: string; p_unit: string }
        Returns: Json
      }
      hotel_media_path: { Args: { _url: string }; Returns: string }
      hotel_media_upload_allowed: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      hotel_media_used: { Args: { _path: string }; Returns: boolean }
      hotel_unit_calendar: {
        Args: { p_from: string; p_to: string; p_unit: string }
        Returns: Json
      }
      hotels_expire: { Args: Record<PropertyKey, never>; Returns: number }
      hotels_remind: { Args: Record<PropertyKey, never>; Returns: number }
      hotels_sitemap: { Args: Record<PropertyKey, never>; Returns: Json }
      i18n_apply_reference_dictionary: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      i18n_apply_reference_dictionary_ky: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      i18n_detect_language: {
        Args: { _preferred: string; _text: string }
        Returns: string
      }
      i18n_lang: { Args: { _lang: string }; Returns: string }
      i18n_merge_synonyms: {
        Args: { _extra: string[]; _list: string[] }
        Returns: string[]
      }
      i18n_norm: { Args: { _text: string }; Returns: string }
      i18n_ref_name: {
        Args: {
          _lang: string
          _name_en: string
          _name_ru: string
          _names: Json
        }
        Returns: string
      }
      i18n_seed_demo_translations: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      instagram_normalize_handle: { Args: { _v: string }; Returns: string }
      instagram_normalize_post_url: { Args: { _v: string }; Returns: string }
      invite_to_trip: {
        Args: { p_trip_id: string; p_user_ids: string[] }
        Returns: number
      }
      is_active_organizer: { Args: { _organizer_id: string }; Returns: boolean }
      is_active_user: { Args: { _user_id: string }; Returns: boolean }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_moderator: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_organizer: { Args: Record<PropertyKey, never>; Returns: boolean }
      is_own_tour: { Args: { _tour_id: string }; Returns: boolean }
      is_synthetic_email: { Args: { _email: string }; Returns: boolean }
      is_tour_editor: { Args: Record<PropertyKey, never>; Returns: boolean }
      jsonb_text_list: {
        Args: {
          _field: string
          _max_items: number
          _max_len: number
          _value: Json
        }
        Returns: string[]
      }
      leave_trip: { Args: { p_trip_id: string }; Returns: Json }
      living_cut: { Args: { _max: number; _t: string }; Returns: string }
      living_mask_contacts: { Args: { _t: string }; Returns: string }
      living_short_name: {
        Args: { _lang: string; _name: string }
        Returns: string
      }
      living_url_encode: { Args: { _t: string }; Returns: string }
      living_visible_tours: {
        Args: { _lang: string }
        Returns: {
          average_rating: number
          id: string
          published_at: string
          title: string
          total_reviews: number
        }[]
      }
      log_admin_action: {
        Args: {
          _action: string
          _entity: string
          _entity_id: string
          _new: Json
          _old: Json
        }
        Returns: undefined
      }
      mark_notifications_read: { Args: { p_ids?: string[] }; Returns: number }
      mark_tour_moderation_edits_seen: {
        Args: { _tour_id: string }
        Returns: undefined
      }
      mark_xp_events_seen: { Args: { p_ids: number[] }; Returns: undefined }
      moderator_queue_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          contest_comments_pending: number
          contest_entries_pending: number
          contest_reports_new: number
          edited_tours: number
          pending_tours: number
          reports_new: number
          xp_claims: number
        }[]
      }
      my_app_push_status: { Args: { p_token?: string }; Returns: Json }
      my_battle_region: { Args: Record<PropertyKey, never>; Returns: Json }
      my_blocked_users: { Args: Record<PropertyKey, never>; Returns: Json }
      my_booking_chats: { Args: { p_lang?: string }; Returns: Json }
      my_booking_organizer_contacts: {
        Args: Record<PropertyKey, never>
        Returns: {
          booking_id: string
          organizer_name: string
          phone: string
          telegram: string
          whatsapp: string
        }[]
      }
      my_chat_safety: { Args: Record<PropertyKey, never>; Returns: Json }
      my_chat_unread: { Args: Record<PropertyKey, never>; Returns: Json }
      my_esim_installation: { Args: { p_order_id: string }; Returns: Json }
      my_esim_league_discount: {
        Args: { p_package_id?: string }
        Returns: Json
      }
      my_esim_orders: { Args: Record<PropertyKey, never>; Returns: Json }
      my_friend_chats: { Args: Record<PropertyKey, never>; Returns: Json }
      my_friend_requests: { Args: Record<PropertyKey, never>; Returns: Json }
      my_friend_unread: { Args: Record<PropertyKey, never>; Returns: Json }
      my_friends: { Args: { p_q?: string }; Returns: Json }
      my_game: { Args: { p_game: string }; Returns: Json }
      my_group_trips: { Args: { p_lang?: string }; Returns: Json }
      my_hotel_requests: { Args: { p_lang?: string }; Returns: Json }
      my_hotel_state: { Args: Record<PropertyKey, never>; Returns: Json }
      my_league_rewards: { Args: Record<PropertyKey, never>; Returns: Json }
      my_notifications: {
        Args: { p_before?: string; p_lang?: string }
        Returns: Json
      }
      my_organizer_id: { Args: Record<PropertyKey, never>; Returns: string }
      my_partner_requests: { Args: Record<PropertyKey, never>; Returns: Json }
      my_passport: { Args: { p_lang?: string }; Returns: Json }
      my_push_status: { Args: { p_endpoint?: string }; Returns: Json }
      my_reply_templates: { Args: Record<PropertyKey, never>; Returns: Json }
      my_shop_deleted: { Args: Record<PropertyKey, never>; Returns: Json }
      my_shop_requests: { Args: { p_lang?: string }; Returns: Json }
      my_shop_state: { Args: Record<PropertyKey, never>; Returns: Json }
      my_team_chat: { Args: Record<PropertyKey, never>; Returns: Json }
      my_team_unread: { Args: Record<PropertyKey, never>; Returns: Json }
      my_telegram_status: { Args: Record<PropertyKey, never>; Returns: Json }
      my_tour_moderation_edits: {
        Args: Record<PropertyKey, never>
        Returns: {
          created_at: string
          fields: string[]
          id: string
          note: string
          tour_id: string
        }[]
      }
      my_tour_stats: { Args: { p_days: number }; Returns: Json }
      my_tour_stats_daily: {
        Args: { p_days: number; p_tour_id: string }
        Returns: {
          accepted: number
          bookings: number
          clicks: number
          day: string
          likes: number
          views: number
          whatsapp: number
        }[]
      }
      my_tour_tickets: {
        Args: { p_booking_id?: string; p_lang?: string }
        Returns: Json
      }
      my_tour_whatsapp_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          last_30: number
          total: number
          tour_id: string
        }[]
      }
      my_trash: { Args: Record<PropertyKey, never>; Returns: Json }
      my_trip_reminders: { Args: { p_lang?: string }; Returns: Json }
      my_whatsapp_status: { Args: Record<PropertyKey, never>; Returns: Json }
      my_wish_matches: { Args: { p_tour_id: string }; Returns: Json }
      my_xp_claims: {
        Args: Record<PropertyKey, never>
        Returns: {
          altitude: number
          created_at: string
          days: number
          decided_at: string
          description: string
          hike_date: string
          id: string
          info_added_at: string
          info_request: string
          info_text: string
          kind: string
          location_id: string
          location_name: string
          photos: Json
          place_text: string
          reason_code: string
          region_code: string
          status: string
          xp_awarded: number
        }[]
      }
      ops_check: { Args: Record<PropertyKey, never>; Returns: Json }
      organizer_add_departures: {
        Args: { p_dates: string[]; p_seats: number; p_tour_id: string }
        Returns: number
      }
      organizer_booking_leagues: {
        Args: { p_bookings: string[] }
        Returns: Json
      }
      organizer_cancel_departure: {
        Args: { p_departure_id: string; p_reason?: string }
        Returns: number
      }
      organizer_dashboard_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          average_rating: number
          bookings_30d: number
          new_bookings: number
          published_tours: number
          total_reviews: number
          total_tours: number
        }[]
      }
      organizer_date_participants: {
        Args: { p_date: string; p_tour_id: string }
        Returns: Json
      }
      organizer_delete_league_discount: {
        Args: { p_id: string }
        Returns: undefined
      }
      organizer_departure_participants: {
        Args: { p_departure_id: string }
        Returns: Json
      }
      organizer_group_bookings: {
        Args: { p_booking_ids?: string[] }
        Returns: Json
      }
      organizer_mark_attendance: {
        Args: { p_booking_id: string; p_status: string }
        Returns: Json
      }
      organizer_my_league_discounts: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      organizer_response_stats: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      organizer_reviews: {
        Args: { _limit?: number }
        Returns: {
          author_name: string
          created_at: string
          id: string
          language: string
          organizer_reply: string
          rating: number
          text: string
          tour_id: string
          tour_title: string
        }[]
      }
      organizer_save_league_discount: {
        Args: { p_min_league: string; p_percent: number; p_tour: string }
        Returns: string
      }
      organizer_tour_departures: { Args: { p_tour_id: string }; Returns: Json }
      organizer_update_departure: {
        Args: { p_departure_id: string; p_seats?: number; p_status?: string }
        Returns: undefined
      }
      organizer_xp_dispute: {
        Args: { p_booking_id: string; p_note?: string }
        Returns: undefined
      }
      organizer_xp_marks: {
        Args: { p_booking_ids?: string[] }
        Returns: {
          award_after: string
          booking_id: string
          can_dispute: boolean
          disputed_at: string
          marked_at: string
        }[]
      }
      partner_instagram_ok: { Args: { _url: string }; Returns: boolean }
      partner_request_file_type: { Args: { _ext: string }; Returns: string }
      partner_request_file_used: { Args: { _name: string }; Returns: boolean }
      partner_request_raise: { Args: { _code: string }; Returns: undefined }
      partner_telegram_ok: { Args: { _url: string }; Returns: boolean }
      partner_website_ok: { Args: { _url: string }; Returns: boolean }
      profile_is_complete: { Args: { _uid?: string }; Returns: boolean }
      purge_demo_data: { Args: Record<PropertyKey, never>; Returns: Json }
      push_apns_report: {
        Args: { p_configured: boolean; p_error?: string; p_ok?: boolean }
        Returns: undefined
      }
      push_device_report: {
        Args: { p_id: string; p_reason?: string; p_status: number }
        Returns: string
      }
      push_fcm_report: {
        Args: { p_configured: boolean; p_error?: string; p_ok?: boolean }
        Returns: undefined
      }
      push_mark_run: { Args: Record<PropertyKey, never>; Returns: undefined }
      push_notifications_claim: {
        Args: { p_hotels?: boolean; p_limit?: number }
        Returns: Json
      }
      push_notifications_mark: {
        Args: {
          p_error?: string
          p_final?: boolean
          p_id: string
          p_ok: boolean
        }
        Returns: undefined
      }
      push_notifications_ping: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      push_notify_kick: { Args: Record<PropertyKey, never>; Returns: string }
      push_subscription_report: {
        Args: { p_id: string; p_status: number }
        Returns: string
      }
      push_trip_reminders_enqueue: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      queue_telegram_test_message: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      recalc_ratings: {
        Args: { _organizer_id: string; _tour_id: string }
        Returns: undefined
      }
      register_push_device: {
        Args: {
          p_app_version?: string
          p_environment?: string
          p_lang?: string
          p_platform?: string
          p_token: string
        }
        Returns: Json
      }
      remove_friend: { Args: { other: string }; Returns: undefined }
      remove_trip_member: {
        Args: { p_trip_id: string; p_user_id: string }
        Returns: undefined
      }
      reorder_reply_templates: { Args: { p_ids: string[] }; Returns: undefined }
      reply_to_review: {
        Args: { reply: string; review_id: string }
        Returns: undefined
      }
      report_chat: {
        Args: {
          p_comment?: string
          p_kind: string
          p_reason: string
          p_ref: string
        }
        Returns: Json
      }
      report_client_error: {
        Args: {
          p_fingerprint: string
          p_lang: string
          p_message: string
          p_path: string
          p_release: string
          p_stack: string
          p_user_agent: string
        }
        Returns: undefined
      }
      report_contest_content: {
        Args: {
          p_comment?: string
          p_reason: string
          p_target_id: string
          p_target_type: string
        }
        Returns: string
      }
      report_hotel_review: {
        Args: { p_comment?: string; p_id: string; p_reason: string }
        Returns: undefined
      }
      report_profile: {
        Args: { p_comment?: string; p_reason: string; p_username: string }
        Returns: undefined
      }
      report_review: {
        Args: { _comment?: string; _reason: string; _review_id: string }
        Returns: undefined
      }
      report_server_error: {
        Args: {
          p_fingerprint: string
          p_lang: string
          p_message: string
          p_path: string
          p_release: string
          p_source: string
          p_stack: string
          p_user_agent: string
        }
        Returns: undefined
      }
      report_shop_review: {
        Args: { p_comment?: string; p_id: string; p_reason: string }
        Returns: undefined
      }
      respond_friend_request: {
        Args: { accept: boolean; other: string }
        Returns: Json
      }
      respond_trip: {
        Args: { p_accept: boolean; p_trip_id: string }
        Returns: Json
      }
      save_my_profile: {
        Args: {
          bio?: string
          city?: string
          cover?: string
          first_name: string
          last_name: string
          phone?: string
          username: string
        }
        Returns: Json
      }
      save_profile_privacy: {
        Args: {
          p_achievements?: string
          p_completed?: string
          p_friends_list?: string
          p_reviews?: string
          p_upcoming?: string
          p_who_can_add?: string
          p_wishlist?: string
        }
        Returns: Json
      }
      save_push_subscription: {
        Args: {
          p_auth: string
          p_endpoint: string
          p_lang?: string
          p_p256dh: string
          p_user_agent?: string
        }
        Returns: Json
      }
      save_reply_template: {
        Args: { p_body: string; p_id: string; p_lang: string; p_title: string }
        Returns: Json
      }
      save_tour: { Args: { _data: Json; _tour_id: string }; Returns: string }
      save_tour_world: {
        Args: { _data: Json; _tour_id: string }
        Returns: undefined
      }
      search_shop_items: {
        Args: {
          p_category?: string
          p_city?: string
          p_lang?: string
          p_limit?: number
          p_mode?: string
          p_offset?: number
          p_query?: string
          p_seller?: string
        }
        Returns: Json
      }
      search_tours: {
        Args: { p_lang?: string; p_limit?: number; p_query?: string }
        Returns: Database["public"]["CompositeTypes"]["tour_card"][]
        SetofOptions: {
          from: "*"
          to: "tour_card"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      search_travellers: { Args: { p_q: string }; Returns: Json }
      seller_delete_shop_item: { Args: { p_id: string }; Returns: string[] }
      seller_reply_shop_review: {
        Args: { p_id: string; p_reply: string }
        Returns: undefined
      }
      seller_save_shop_item: {
        Args: { p_data: Json; p_id: string }
        Returns: Json
      }
      seller_save_shop_profile: { Args: { p_data: Json }; Returns: Json }
      seller_set_shop_item_active: {
        Args: { p_active: boolean; p_id: string }
        Returns: undefined
      }
      seller_set_shop_request_status: {
        Args: { p_id: string; p_note?: string; p_status: string }
        Returns: undefined
      }
      seller_shop_overview: { Args: Record<PropertyKey, never>; Returns: Json }
      seller_shop_requests: { Args: { p_status?: string }; Returns: Json }
      seller_shop_reviews: { Args: Record<PropertyKey, never>; Returns: Json }
      seller_submit_shop_item: { Args: { p_id: string }; Returns: undefined }
      send_booking_message: {
        Args: { p_body: string; p_booking: string }
        Returns: Json
      }
      send_booking_message_once: {
        Args: { p_body: string; p_booking: string; p_client_id: string }
        Returns: Json
      }
      send_friend_message: {
        Args: { p_body: string; p_username: string }
        Returns: Json
      }
      send_friend_message_once: {
        Args: { p_body: string; p_client_id: string; p_username: string }
        Returns: Json
      }
      send_friend_request: { Args: { target: string }; Returns: Json }
      send_team_message: { Args: { p_body: string }; Returns: Json }
      send_team_message_once: {
        Args: { p_body: string; p_client_id: string }
        Returns: Json
      }
      send_test_push: { Args: Record<PropertyKey, never>; Returns: boolean }
      send_trip_booking: {
        Args: {
          comment?: string
          contact_email?: string
          contact_name: string
          contact_phone: string
          p_trip_id: string
        }
        Returns: Json
      }
      seo_page_langs: {
        Args: {
          p_has_text: boolean
          p_original: string
          p_translated: string[]
        }
        Returns: string[]
      }
      set_active_mode: { Args: { mode: string }; Returns: undefined }
      set_app_push_prefs: {
        Args: {
          p_battle?: boolean
          p_bookings?: boolean
          p_chat?: boolean
          p_contests?: boolean
          p_new_tours?: boolean
          p_trips?: boolean
          p_xp?: boolean
        }
        Returns: Json
      }
      set_contest_news_opt_in: { Args: { p_value: boolean }; Returns: boolean }
      set_departure_waitlist: {
        Args: { p_departure_id: string; p_on: boolean }
        Returns: boolean
      }
      set_email_notifications: {
        Args: { enabled: boolean }
        Returns: undefined
      }
      set_instagram_handle: { Args: { p_handle: string }; Returns: string }
      set_invited_by: { Args: { p_nick: string }; Returns: boolean }
      set_item_visibility: {
        Args: { p_kind: string; p_ref_id: string; p_visibility: string }
        Returns: Json
      }
      set_my_name_once: {
        Args: { p_first_name: string; p_last_name?: string }
        Returns: undefined
      }
      set_preferred_language: { Args: { p_lang: string }; Returns: undefined }
      set_push_prefs: {
        Args: { p_bookings?: boolean; p_chat?: boolean; p_trips?: boolean }
        Returns: Json
      }
      set_telegram_notifications: {
        Args: { enabled: boolean }
        Returns: undefined
      }
      set_telegram_ops_notifications: {
        Args: { enabled: boolean }
        Returns: undefined
      }
      set_telegram_social_notifications: {
        Args: { enabled: boolean }
        Returns: undefined
      }
      set_tour_allow_custom_date: {
        Args: { p_allow: boolean; p_tour_id: string }
        Returns: boolean
      }
      set_tour_hidden: {
        Args: { _hidden: boolean; _tour_id: string }
        Returns: undefined
      }
      set_tour_like: {
        Args: { p_on?: boolean; p_tour_id: string }
        Returns: Json
      }
      set_tour_meeting: {
        Args: {
          p_lat?: number
          p_lng?: number
          p_time?: string
          p_time_zone?: string
          p_tour_id: string
        }
        Returns: Json
      }
      set_tour_season: {
        Args: { _months: number[]; _tour_id: string }
        Returns: number[]
      }
      set_tour_whatsapp: {
        Args: { _tour_id: string; _whatsapp: string }
        Returns: string
      }
      set_trip_seats: {
        Args: { p_seats: number; p_trip_id: string }
        Returns: undefined
      }
      set_xp_notify: { Args: { p_on: boolean }; Returns: boolean }
      shop_account_notify: {
        Args: {
          _data: Json
          _key: string
          _kind: string
          _lang: string
          _user: string
        }
        Returns: undefined
      }
      shop_chat_of: { Args: { _user: string }; Returns: number }
      shop_document_state: { Args: { _name: string }; Returns: string }
      shop_document_type: { Args: { _ext: string }; Returns: string }
      shop_document_upload_allowed: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      shop_is_seller: { Args: Record<PropertyKey, never>; Returns: boolean }
      shop_item_all_photos: {
        Args: {
          i: Omit<
            Database["public"]["Tables"]["shop_items"]["Row"],
            Database["public"]["Tables"]["shop_items"]["ComputedFields"]
          >
        }
        Returns: string[]
      }
      shop_item_card: {
        Args: {
          c: Omit<
            Database["public"]["Tables"]["shop_categories"]["Row"],
            Database["public"]["Tables"]["shop_categories"]["ComputedFields"]
          >
          i: Omit<
            Database["public"]["Tables"]["shop_items"]["Row"],
            Database["public"]["Tables"]["shop_items"]["ComputedFields"]
          >
          p_lang: string
          s: Omit<
            Database["public"]["Tables"]["shop_sellers"]["Row"],
            Database["public"]["Tables"]["shop_sellers"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      shop_item_moderated: {
        Args: {
          i: Omit<
            Database["public"]["Tables"]["shop_items"]["Row"],
            Database["public"]["Tables"]["shop_items"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      shop_item_parse: {
        Args: { p_data: Json }
        Returns: {
          category_id: string
          created_at: string
          description_en: string | null
          description_ky: string | null
          description_ru: string | null
          edit_status: string | null
          id: string
          is_active: boolean
          match_words: string[]
          pack_items: string[]
          pending_edit: Json | null
          photos: string[]
          quantity: number | null
          reject_reason: string | null
          rent_blocked: boolean
          rent_deposit: number | null
          rent_deposit_saved: number | null
          rent_hidden: boolean
          rent_min_days: number
          rent_price_day: number | null
          rent_price_saved: number | null
          reviewed_at: string | null
          reviewed_by: string | null
          sale_price: number | null
          seller_id: string
          sizes: string[]
          slug: string
          sort_order: number
          status: string
          submitted_at: string | null
          title_en: string | null
          title_ky: string | null
          title_ru: string
          updated_at: string
        }
        SetofOptions: {
          from: "*"
          to: "shop_items"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      shop_item_slug: {
        Args: { _seller: string; _skip?: string; _title: string }
        Returns: string
      }
      shop_lang: { Args: { p_lang: string }; Returns: string }
      shop_media_check: {
        Args: { _owners: string[]; _url: string }
        Returns: undefined
      }
      shop_media_path: { Args: { _url: string }; Returns: string }
      shop_media_used: { Args: { _name: string }; Returns: boolean }
      shop_my_seller: {
        Args: { _write?: boolean }
        Returns: {
          address: string | null
          blocked_off: boolean
          city: string | null
          created_at: string
          deleted_at: string | null
          deleted_reason: string | null
          description_en: string | null
          description_ky: string | null
          description_ru: string | null
          hours: string | null
          id: string
          is_active: boolean
          is_sample: boolean
          kind: string
          logo_url: string | null
          name: string
          partner_id: string | null
          phone: string | null
          purged_at: string | null
          rating_avg: number
          rating_count: number
          region_id: string | null
          rent_allowed: boolean
          slug: string
          sort_order: number
          telegram_chat_id: number | null
          updated_at: string
          user_id: string | null
          whatsapp: string | null
        }
        SetofOptions: {
          from: "*"
          to: "shop_sellers"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      shop_rating_recalc: { Args: { _seller: string }; Returns: undefined }
      shop_rent_off: {
        Args: { p_item_blocked: boolean; p_seller_id: string }
        Returns: boolean
      }
      shop_request_json: {
        Args: {
          p_lang: string
          p_staff: boolean
          r: Omit<
            Database["public"]["Tables"]["shop_requests"]["Row"],
            Database["public"]["Tables"]["shop_requests"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      shop_request_move: {
        Args: {
          _id: string
          _note: string
          _reason_required: boolean
          _seller: string
          _status: string
        }
        Returns: string
      }
      shop_request_notify: {
        Args: { _kind: string; _request: string }
        Returns: undefined
      }
      shop_review_check: {
        Args: { p_rating: number; p_text: string }
        Returns: string
      }
      shop_review_json: {
        Args: {
          r: Omit<
            Database["public"]["Tables"]["shop_reviews"]["Row"],
            Database["public"]["Tables"]["shop_reviews"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      shop_seller_card: {
        Args: {
          p_lang: string
          s: Omit<
            Database["public"]["Tables"]["shop_sellers"]["Row"],
            Database["public"]["Tables"]["shop_sellers"]["ComputedFields"]
          >
        }
        Returns: Json
      }
      shop_seller_slug: {
        Args: { _name: string; _skip?: string }
        Returns: string
      }
      shop_sitemap: { Args: Record<PropertyKey, never>; Returns: Json }
      shop_staff_media_check: {
        Args: { _owners: string[]; _url: string }
        Returns: undefined
      }
      shop_text: {
        Args: { p_en: string; p_ky: string; p_lang: string; p_ru: string }
        Returns: string
      }
      shop_text_list: {
        Args: { _lower?: boolean; _value: Json }
        Returns: string[]
      }
      shop_username_of: { Args: { _user: string }; Returns: string }
      site_flag: { Args: { p_key: string }; Returns: boolean }
      site_media_check: {
        Args: { _folder: string; _kind: string; _url: string }
        Returns: undefined
      }
      site_media_in_use: { Args: { _path: string }; Returns: boolean }
      site_media_path: { Args: { _url: string }; Returns: string }
      sitemap_entries: {
        Args: { p_kind?: string; p_slug?: string }
        Returns: {
          is_demo: boolean
          kind: string
          langs: string[]
          slug: string
          updated_at: string
        }[]
      }
      slugify: { Args: { _value: string }; Returns: string }
      social_badge_counts: { Args: Record<PropertyKey, never>; Returns: Json }
      soft_delete_tour: { Args: { _tour_id: string }; Returns: undefined }
      staff_booking_league_discounts: {
        Args: { p_ids: string[] }
        Returns: Json
      }
      staff_chat_filter_terms: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      staff_chat_reports: { Args: { p_status?: string }; Returns: Json }
      staff_chat_signals: { Args: { p_status?: string }; Returns: Json }
      staff_claim_tour_review: { Args: { p_tour_id: string }; Returns: Json }
      staff_claim_xp_claim: { Args: { p_claim: string }; Returns: undefined }
      staff_decide_xp_claim: {
        Args: {
          p_claim: string
          p_comment?: string
          p_decision: string
          p_reason_code?: string
          p_xp?: number
        }
        Returns: undefined
      }
      staff_delete_chat_filter_term: {
        Args: { p_id: string }
        Returns: undefined
      }
      staff_delete_collection: { Args: { p_id: string }; Returns: undefined }
      staff_delete_shop: {
        Args: { p_id: string; p_reason: string }
        Returns: number
      }
      staff_dismiss_hotel_review_report: {
        Args: { p_id: string }
        Returns: undefined
      }
      staff_dismiss_shop_review_report: {
        Args: { p_id: string }
        Returns: undefined
      }
      staff_featured: { Args: Record<PropertyKey, never>; Returns: Json }
      staff_hotel_applications: { Args: { p_status?: string }; Returns: Json }
      staff_hotel_counts: { Args: Record<PropertyKey, never>; Returns: Json }
      staff_hotel_hosts: { Args: { p_query?: string }; Returns: Json }
      staff_hotel_requests: { Args: { p_status?: string }; Returns: Json }
      staff_hotel_review_reports: { Args: { p_status?: string }; Returns: Json }
      staff_hotels: { Args: { p_status?: string }; Returns: Json }
      staff_merge_custom_activity: {
        Args: { p_activity_id: string; p_name: string }
        Returns: number
      }
      staff_merge_custom_city: {
        Args: { p_city_id: string; p_country: string; p_name: string }
        Returns: number
      }
      staff_partner_requests: {
        Args: { p_limit?: number; p_offset?: number; p_status?: string }
        Returns: Json
      }
      staff_partner_requests_new: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      staff_profile_reports: { Args: { p_status?: string }; Returns: Json }
      staff_release_tour_review: {
        Args: { p_tour_id: string }
        Returns: boolean
      }
      staff_resolve_chat_report: {
        Args: { p_action: string; p_id: string; p_note?: string }
        Returns: undefined
      }
      staff_resolve_chat_signal: {
        Args: { p_action: string; p_id: string; p_note?: string }
        Returns: undefined
      }
      staff_resolve_profile_report: {
        Args: { p_id: string }
        Returns: undefined
      }
      staff_review_hotel: {
        Args: {
          p_approve: boolean
          p_id: string
          p_reason?: string
          p_updated_at?: string
        }
        Returns: undefined
      }
      staff_review_hotel_application: {
        Args: { p_approve: boolean; p_id: string; p_reason?: string }
        Returns: undefined
      }
      staff_review_shop_application: {
        Args: { p_approve: boolean; p_id: string; p_reason?: string }
        Returns: Json
      }
      staff_review_shop_item: {
        Args: {
          p_approve: boolean
          p_id: string
          p_reason?: string
          p_seen?: string
        }
        Returns: Json
      }
      staff_save_activity: { Args: { p_data: Json }; Returns: string }
      staff_save_chat_filter_term: {
        Args: {
          p_active?: boolean
          p_category: string
          p_id: string
          p_mode: string
          p_note?: string
          p_term: string
        }
        Returns: string
      }
      staff_save_city: { Args: { p_data: Json }; Returns: string }
      staff_save_collection: { Args: { p_data: Json }; Returns: string }
      staff_save_hotel_host: { Args: { p: Json }; Returns: string }
      staff_send_team_message: {
        Args: { p_body: string; p_user: string }
        Returns: Json
      }
      staff_set_category_gold: {
        Args: { p_category_id: string; p_gold: boolean; p_until?: string }
        Returns: undefined
      }
      staff_set_hotel_review_hidden: {
        Args: { p_comment?: string; p_hidden: boolean; p_id: string }
        Returns: undefined
      }
      staff_set_partner_request: {
        Args: { p_id: string; p_note?: string; p_status: string }
        Returns: undefined
      }
      staff_set_shop_rent: {
        Args: { p_id: string; p_on: boolean; p_scope: string }
        Returns: number
      }
      staff_set_shop_review_hidden: {
        Args: { p_comment?: string; p_hidden: boolean; p_id: string }
        Returns: undefined
      }
      staff_set_tour_top_pick: {
        Args: { p_on: boolean; p_tour_id: string; p_until?: string }
        Returns: undefined
      }
      staff_shop_applications: { Args: { p_status?: string }; Returns: Json }
      staff_shop_counts: { Args: Record<PropertyKey, never>; Returns: Json }
      staff_shop_moderation: { Args: Record<PropertyKey, never>; Returns: Json }
      staff_shop_review_reports: { Args: { p_status?: string }; Returns: Json }
      staff_team_chat: { Args: { p_user: string }; Returns: Json }
      staff_team_chat_read: { Args: { p_user: string }; Returns: undefined }
      staff_team_chats: { Args: { p_query?: string }; Returns: Json }
      staff_team_find_people: { Args: { p_query: string }; Returns: Json }
      staff_team_unread: { Args: Record<PropertyKey, never>; Returns: number }
      staff_tour_diff: { Args: { p_tour_id: string }; Returns: Json }
      staff_tour_editors: {
        Args: Record<PropertyKey, never>
        Returns: {
          id: string
        }[]
      }
      staff_trash: { Args: Record<PropertyKey, never>; Returns: Json }
      staff_undo_xp_claim: {
        Args: { p_claim: string; p_comment?: string }
        Returns: undefined
      }
      staff_user_card: { Args: { p_user_id: string }; Returns: Json }
      staff_world: { Args: Record<PropertyKey, never>; Returns: Json }
      staff_xp_adjust: {
        Args: {
          p_amount: number
          p_comment: string
          p_reason_code: string
          p_user: string
        }
        Returns: number
      }
      staff_xp_claims_queue: {
        Args: { p_status?: string }
        Returns: {
          account_created_at: string
          achievements: string[]
          altitude: number
          claimed_at: string
          claimed_by: string
          claimed_by_name: string
          claims_banned_until: string
          created_at: string
          days: number
          decided_at: string
          decided_by: string
          decided_by_nick: string
          default_xp: number
          description: string
          hike_date: string
          id: string
          info_added_at: string
          info_request: string
          info_requested_at: string
          info_text: string
          kind: string
          league: string
          location_altitude: number
          location_id: string
          location_name: string
          nick: string
          photos: Json
          place_text: string
          reason_code: string
          region_code: string
          staff_comment: string
          status: string
          total: number
          user_claims: Json
          user_id: string
          user_name: string
          xp_awarded: number
        }[]
      }
      staff_xp_ledger: {
        Args: {
          p_actor?: string
          p_before_id?: number
          p_from?: string
          p_limit?: number
          p_source?: string
          p_to?: string
          p_user?: string
        }
        Returns: {
          actor_id: string
          actor_name: string
          actor_nick: string
          amount: number
          comment: string
          created_at: string
          id: number
          name: string
          nick: string
          reason_code: string
          reversed_by: number
          reverses_id: number
          rule_code: string
          source: string
          source_ref: string
          user_id: string
        }[]
      }
      staff_xp_restrict: {
        Args: {
          p_days: number
          p_kind: string
          p_reason: string
          p_user: string
        }
        Returns: undefined
      }
      staff_xp_reverse: {
        Args: { p_comment: string; p_ledger_id: number; p_reason_code: string }
        Returns: number
      }
      staff_xp_user: { Args: { p_user: string }; Returns: Json }
      start_reply_templates: { Args: { p_templates: Json }; Returns: Json }
      submit_contest_entry: {
        Args: {
          p_accept_license?: boolean
          p_accept_rules?: boolean
          p_confirm_adult?: boolean
          p_contest_id: string
          p_height: number
          p_instagram_post_url?: string
          p_location_id?: string
          p_photo_path: string
          p_story?: string
          p_title?: string
          p_width: number
        }
        Returns: string
      }
      submit_hotel_application: { Args: { p: Json }; Returns: string }
      submit_hotel_request: {
        Args: {
          p_check_in: string
          p_check_out: string
          p_comment?: string
          p_guests: number
          p_lang?: string
          p_name: string
          p_phone: string
          p_quantity: number
          p_total: number
          p_unit: string
        }
        Returns: string
      }
      submit_hotel_review: {
        Args: {
          p_lang?: string
          p_rating: number
          p_request: string
          p_text?: string
        }
        Returns: string
      }
      submit_partner_request: { Args: { p_data: Json }; Returns: string }
      submit_shop_request: {
        Args: {
          p_comment?: string
          p_date_from?: string
          p_date_to?: string
          p_item: string
          p_lang?: string
          p_mode: string
          p_name?: string
          p_phone?: string
          p_quantity?: number
          p_size?: string
          p_tour_slug?: string
        }
        Returns: string
      }
      submit_shop_review: {
        Args: {
          p_lang?: string
          p_rating: number
          p_request: string
          p_text?: string
        }
        Returns: string
      }
      submit_shop_seller_application: {
        Args: { p_data: Json }
        Returns: string
      }
      submit_tour_for_review: { Args: { _tour_id: string }; Returns: undefined }
      submit_tour_request: {
        Args: {
          p_category?: string
          p_duration?: string
          p_format?: string
          p_lang?: string
          p_month?: number
          p_price_max?: number
        }
        Returns: boolean
      }
      submit_xp_claim: {
        Args: {
          p_altitude: number
          p_days: number
          p_description: string
          p_hike_date: string
          p_kind: string
          p_location_id: string
          p_photos: Json
          p_place_text: string
          p_region_code: string
        }
        Returns: string
      }
      team_chat_read: { Args: Record<PropertyKey, never>; Returns: undefined }
      telegram_booking_brief: {
        Args: { _booking_id: string; _telegram_id: number }
        Returns: Json
      }
      telegram_bot_username: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      telegram_change_booking_status: {
        Args: {
          _telegram_id: number
          booking_id: string
          new_status: string
          reason?: string
        }
        Returns: Json
      }
      telegram_chat_claim: {
        Args: { p_kinds?: string[]; p_limit?: number }
        Returns: Json
      }
      telegram_chat_mark: {
        Args: {
          p_error?: string
          p_final?: boolean
          p_id: string
          p_message_id?: number
          p_ok: boolean
        }
        Returns: undefined
      }
      telegram_chat_state: {
        Args: { _blocked: boolean; _chat_id: number; _telegram_id: number }
        Returns: undefined
      }
      telegram_chat_user: { Args: { _telegram_id: number }; Returns: Json }
      telegram_connected: { Args: { _uid?: string }; Returns: boolean }
      telegram_link_chat: {
        Args: {
          _chat_id: number
          _first_name?: string
          _last_name?: string
          _telegram_id: number
          _token: string
          _username?: string
        }
        Returns: Json
      }
      telegram_mark_run: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      telegram_notifications_claim: {
        Args: {
          p_booking_reminders?: boolean
          p_limit?: number
          p_seat_free?: boolean
          p_tour_edits?: boolean
          p_tour_moderation?: boolean
          p_trash_warnings?: boolean
          p_trip_reminders?: boolean
          p_whatsapp_login?: boolean
          p_xp_marks?: boolean
        }
        Returns: Json
      }
      telegram_notifications_mark: {
        Args: {
          p_error?: string
          p_final?: boolean
          p_id: string
          p_message_id?: number
          p_ok: boolean
        }
        Returns: undefined
      }
      telegram_notifications_ping: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      telegram_notify_kick: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      telegram_required_for_organizers: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      telegram_set_avatar: {
        Args: { _avatar_url: string; _user_id: string }
        Returns: boolean
      }
      telegram_set_bot: { Args: { _bot_username: string }; Returns: undefined }
      telegram_set_notify: {
        Args: { _enabled: boolean; _telegram_id: number }
        Returns: undefined
      }
      telegram_shop_claim: {
        Args: { p_kinds?: string[]; p_limit?: number }
        Returns: Json
      }
      telegram_shop_mark: {
        Args: {
          p_error?: string
          p_final?: boolean
          p_id: string
          p_message_id?: number
          p_ok: boolean
        }
        Returns: undefined
      }
      telegram_sign_in: {
        Args: { _claims: Json; _telegram_id: number; _user_id: string }
        Returns: Json
      }
      telegram_social_claim: { Args: { p_limit?: number }; Returns: Json }
      telegram_social_mark: {
        Args: {
          p_error?: string
          p_final?: boolean
          p_id: string
          p_message_id?: number
          p_ok: boolean
        }
        Returns: undefined
      }
      telegram_trip_reminders_enqueue: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      telegram_trip_reminders_kick: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      toggle_contest_like: { Args: { p_entry_id: string }; Returns: Json }
      toggle_go_with: {
        Args: { p_owner: string; p_tour_id: string }
        Returns: Json
      }
      tour_demand_summary: {
        Args: { p_days?: number }
        Returns: {
          category_id: string
          category_name: string
          duration: string
          format: string
          month: number
          price_max: number
          requests: number
        }[]
      }
      tour_is_visible: { Args: { _tour_id: string }; Returns: boolean }
      tour_like_state: { Args: { p_tour_id: string }; Returns: Json }
      tour_owner_id: { Args: { _tour_id: string }; Returns: string }
      tour_reviews: {
        Args: { _limit?: number; _tour_id: string }
        Returns: {
          author_name: string
          created_at: string
          id: string
          language: string
          organizer_reply: string
          rating: number
          text: string
        }[]
      }
      tour_reviews_by_slug: {
        Args: { _limit?: number; _slug: string }
        Returns: {
          author_name: string
          created_at: string
          id: string
          language: string
          organizer_reply: string
          rating: number
          text: string
        }[]
      }
      track_shop: {
        Args: { p_item_id: string; p_kind: string }
        Returns: undefined
      }
      track_tour: {
        Args: { p_kind: string; p_tour_id: string }
        Returns: undefined
      }
      trash_daily: { Args: Record<PropertyKey, never>; Returns: Json }
      trash_files_claim: { Args: { p_limit?: number }; Returns: Json }
      trash_files_done: { Args: { p_ids: number[] }; Returns: undefined }
      trash_purge_now: { Args: { p_id: string }; Returns: undefined }
      trash_restore: { Args: { p_id: string }; Returns: Json }
      trip_link_join: { Args: { p_code: string }; Returns: Json }
      tutorial_text: {
        Args: { _data: Json; _key: string; _max: number }
        Returns: string
      }
      tutorial_youtube_ok: { Args: { _url: string }; Returns: boolean }
      unblock_user: { Args: { other: string }; Returns: undefined }
      unique_reference_slug: {
        Args: { _table: string; _value: string }
        Returns: string
      }
      unique_tour_slug: {
        Args: { _exclude?: string; _title: string }
        Returns: string
      }
      unlink_telegram: { Args: Record<PropertyKey, never>; Returns: undefined }
      unlink_whatsapp: { Args: Record<PropertyKey, never>; Returns: undefined }
      unregister_push_device: { Args: { p_token: string }; Returns: Json }
      update_contest_entry: {
        Args: {
          p_entry_id: string
          p_instagram_post_url?: string
          p_location_id?: string
          p_story?: string
          p_title?: string
        }
        Returns: undefined
      }
      update_group_trip: {
        Args: {
          p_desired_date?: string
          p_note?: string
          p_seats?: number
          p_trip_id: string
        }
        Returns: undefined
      }
      update_hotel_review: {
        Args: { p_id: string; p_rating: number; p_text?: string }
        Returns: undefined
      }
      update_review: {
        Args: { rating: number; review_id: string; text: string }
        Returns: undefined
      }
      update_shop_review: {
        Args: { p_id: string; p_rating: number; p_text?: string }
        Returns: undefined
      }
      upsert_organizer_translation: {
        Args: { p_description: string; p_lang: string }
        Returns: string
      }
      upsert_tour_translation: {
        Args: { p_data: Json; p_lang: string; p_tour_id: string }
        Returns: string
      }
      username_available: { Args: { _username: string }; Returns: boolean }
      username_normalize: { Args: { _username: string }; Returns: string }
      wa_digits: { Args: { p: string }; Returns: string }
      want_to_join: {
        Args: { p_owner: string; p_ref_id: string; p_src: string }
        Returns: Json
      }
      whatsapp_code_check: {
        Args: { p_code_hash: string; p_id: string }
        Returns: Json
      }
      whatsapp_code_issue: {
        Args: {
          p_code_hash: string
          p_id: string
          p_intent: Json
          p_ip_hash: string
          p_link_user_id: string
          p_mode: string
          p_phone: string
        }
        Returns: Json
      }
      whatsapp_code_sent: {
        Args: { p_id: string; p_ok: boolean }
        Returns: undefined
      }
      whatsapp_request_confirm: {
        Args: { p_bsuid: string; p_code_hash: string; p_phone: string }
        Returns: Json
      }
      whatsapp_request_issue: {
        Args: {
          p_code_hash: string
          p_id: string
          p_intent: Json
          p_ip_hash: string
          p_link_user_id: string
          p_mode: string
          p_poll_hash: string
        }
        Returns: Json
      }
      whatsapp_request_poll: {
        Args: { p_id: string; p_poll_hash: string }
        Returns: Json
      }
      whatsapp_sign_in: {
        Args: { p_phone: string; p_user_id: string }
        Returns: Json
      }
      whatsapp_sign_in_identity: {
        Args: { p_bsuid: string; p_phone: string; p_user_id: string }
        Returns: Json
      }
      whatsapp_user_by_bsuid: { Args: { p_bsuid: string }; Returns: string }
      whatsapp_user_by_phone: { Args: { p_phone: string }; Returns: string }
      withdraw_contest_entry: {
        Args: { p_entry_id: string }
        Returns: undefined
      }
      world_names_check: {
        Args: { _data: Json; _max: number; _min: number }
        Returns: undefined
      }
      world_tour_json: {
        Args: { _lang: string; _tour_id: string }
        Returns: Json
      }
      xp_award: {
        Args: {
          p_actor?: string
          p_amount: number
          p_comment?: string
          p_quiet?: boolean
          p_reason_code?: string
          p_rule_code: string
          p_source: string
          p_source_ref: string
          p_user: string
        }
        Returns: number
      }
      xp_award_due: { Args: Record<PropertyKey, never>; Returns: Json }
      xp_backfill: { Args: Record<PropertyKey, never>; Returns: Json }
      xp_claim_photo_upload_allowed: {
        Args: Record<PropertyKey, never>
        Returns: boolean
      }
      xp_events_deliver: { Args: { p_limit?: number }; Returns: Json }
      xp_is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      xp_is_staff: { Args: Record<PropertyKey, never>; Returns: boolean }
      xp_league_for: { Args: { p_total: number }; Returns: string }
      xp_recount_leagues: { Args: Record<PropertyKey, never>; Returns: number }
      xp_reverse: {
        Args: {
          p_actor?: string
          p_comment?: string
          p_ledger_id: number
          p_quiet?: boolean
          p_reason_code?: string
        }
        Returns: number
      }
      xp_reverse_source: {
        Args: {
          p_actor?: string
          p_quiet?: boolean
          p_source: string
          p_source_ref: string
        }
        Returns: number
      }
      xp_unlock_achievement: {
        Args: { p_code: string; p_quiet?: boolean; p_user: string }
        Returns: boolean
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      tour_card: {
        id: string | null
        slug: string | null
        title: string | null
        region_name: string | null
        duration_hours: number | null
        max_participants: number | null
        format: string | null
        price_kgs: number | null
        average_rating: number | null
        total_reviews: number | null
        is_promoted: boolean | null
        organizer_display_name: string | null
        organizer_slug: string | null
        organizer_logo_url: string | null
        organizer_average_rating: number | null
        photos: string[] | null
        short_description: string | null
        published_at: string | null
        organizer_id: string | null
        region_ids: string[] | null
        location_names: string[] | null
        category_ids: string[] | null
        is_translated: boolean | null
        original_language: string | null
        world: Json | null
      }
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
