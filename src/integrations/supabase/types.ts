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
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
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
          desired_date: string
          id: string
          is_demo: boolean
          language: string
          participants_count: number
          status: string
          status_changed_at: string | null
          tour_id: string
          tourist_id: string | null
          updated_at: string
        }
        Insert: {
          cancel_reason?: string | null
          comment?: string | null
          contact_email?: string | null
          contact_name: string
          contact_phone: string
          created_at?: string
          desired_date: string
          id?: string
          is_demo?: boolean
          language?: string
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
          desired_date?: string
          id?: string
          is_demo?: boolean
          language?: string
          participants_count?: number
          status?: string
          status_changed_at?: string | null
          tour_id?: string
          tourist_id?: string | null
          updated_at?: string
        }
        Relationships: [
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
          created_at: string
          icon: string | null
          id: string
          is_active: boolean
          name_en: string
          name_ru: string
          names: Json
          slug: string
          sort_order: number
          synonyms: string[]
        }
        Insert: {
          created_at?: string
          icon?: string | null
          id?: string
          is_active?: boolean
          name_en: string
          name_ru: string
          names?: Json
          slug: string
          sort_order?: number
          synonyms?: string[]
        }
        Update: {
          created_at?: string
          icon?: string | null
          id?: string
          is_active?: boolean
          name_en?: string
          name_ru?: string
          names?: Json
          slug?: string
          sort_order?: number
          synonyms?: string[]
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
      locations: {
        Row: {
          created_at: string
          id: string
          name_en: string
          name_ru: string
          names: Json
          region_id: string
          slug: string
          synonyms: string[]
        }
        Insert: {
          created_at?: string
          id?: string
          name_en: string
          name_ru: string
          names?: Json
          region_id: string
          slug: string
          synonyms?: string[]
        }
        Update: {
          created_at?: string
          id?: string
          name_en?: string
          name_ru?: string
          names?: Json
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
      organizer_profiles: {
        Row: {
          average_rating: number
          city: string | null
          completed_tours_count: number
          created_at: string
          description: string | null
          display_name: string
          id: string
          is_demo: boolean
          logo_url: string | null
          original_language: string
          phone: string | null
          rating_1: number
          rating_2: number
          rating_3: number
          rating_4: number
          rating_5: number
          region_id: string | null
          slug: string
          subscription_plan: string
          telegram: string | null
          total_reviews: number
          type: string
          updated_at: string
          user_id: string
          whatsapp: string | null
        }
        Insert: {
          average_rating?: number
          city?: string | null
          completed_tours_count?: number
          created_at?: string
          description?: string | null
          display_name: string
          id?: string
          is_demo?: boolean
          logo_url?: string | null
          original_language?: string
          phone?: string | null
          rating_1?: number
          rating_2?: number
          rating_3?: number
          rating_4?: number
          rating_5?: number
          region_id?: string | null
          slug: string
          subscription_plan?: string
          telegram?: string | null
          total_reviews?: number
          type?: string
          updated_at?: string
          user_id: string
          whatsapp?: string | null
        }
        Update: {
          average_rating?: number
          city?: string | null
          completed_tours_count?: number
          created_at?: string
          description?: string | null
          display_name?: string
          id?: string
          is_demo?: boolean
          logo_url?: string | null
          original_language?: string
          phone?: string | null
          rating_1?: number
          rating_2?: number
          rating_3?: number
          rating_4?: number
          rating_5?: number
          region_id?: string | null
          slug?: string
          subscription_plan?: string
          telegram?: string | null
          total_reviews?: number
          type?: string
          updated_at?: string
          user_id?: string
          whatsapp?: string | null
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
      profiles: {
        Row: {
          active_mode: string
          avatar_url: string | null
          created_at: string
          id: string
          is_admin: boolean
          name: string | null
          phone: string | null
          preferred_language: string
          status: string
          updated_at: string
        }
        Insert: {
          active_mode?: string
          avatar_url?: string | null
          created_at?: string
          id: string
          is_admin?: boolean
          name?: string | null
          phone?: string | null
          preferred_language?: string
          status?: string
          updated_at?: string
        }
        Update: {
          active_mode?: string
          avatar_url?: string | null
          created_at?: string
          id?: string
          is_admin?: boolean
          name?: string | null
          phone?: string | null
          preferred_language?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      regions: {
        Row: {
          country_code: string
          created_at: string
          id: string
          name_en: string
          name_ru: string
          names: Json
          slug: string
          synonyms: string[]
        }
        Insert: {
          country_code?: string
          created_at?: string
          id?: string
          name_en: string
          name_ru: string
          names?: Json
          slug: string
          synonyms?: string[]
        }
        Update: {
          country_code?: string
          created_at?: string
          id?: string
          name_en?: string
          name_ru?: string
          names?: Json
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
            isOneToOne: true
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
      tour_categories: {
        Row: {
          category_id: string
          created_at: string
          tour_id: string
        }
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
      tour_locations: {
        Row: {
          created_at: string
          location_id: string
          tour_id: string
        }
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
          average_rating: number
          created_at: string
          deleted_at: string | null
          description: string | null
          difficulty: string
          duration_hours: number | null
          edited_after_review: boolean
          end_point: string | null
          format: string
          id: string
          included: string[]
          is_demo: boolean
          is_promoted: boolean
          max_participants: number | null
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
          rejection_reason: string | null
          requirements: string | null
          short_description: string | null
          slug: string
          start_point: string | null
          status: string
          submitted_at: string | null
          title: string
          total_reviews: number
          updated_at: string
          what_to_bring: string[]
        }
        Insert: {
          admin_hidden_reason?: string | null
          average_rating?: number
          created_at?: string
          deleted_at?: string | null
          description?: string | null
          difficulty?: string
          duration_hours?: number | null
          edited_after_review?: boolean
          end_point?: string | null
          format?: string
          id?: string
          included?: string[]
          is_demo?: boolean
          is_promoted?: boolean
          max_participants?: number | null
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
          rejection_reason?: string | null
          requirements?: string | null
          short_description?: string | null
          slug: string
          start_point?: string | null
          status?: string
          submitted_at?: string | null
          title: string
          total_reviews?: number
          updated_at?: string
          what_to_bring?: string[]
        }
        Update: {
          admin_hidden_reason?: string | null
          average_rating?: number
          created_at?: string
          deleted_at?: string | null
          description?: string | null
          difficulty?: string
          duration_hours?: number | null
          edited_after_review?: boolean
          end_point?: string | null
          format?: string
          id?: string
          included?: string[]
          is_demo?: boolean
          is_promoted?: boolean
          max_participants?: number | null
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
          rejection_reason?: string | null
          requirements?: string | null
          short_description?: string | null
          slug?: string
          start_point?: string | null
          status?: string
          submitted_at?: string | null
          title?: string
          total_reviews?: number
          updated_at?: string
          what_to_bring?: string[]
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
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_audit_admins: {
        Args: never
        Returns: {
          email: string
          id: string
          name: string
        }[]
      }
      admin_change_booking_status: {
        Args: { _booking_id: string; _comment: string; _new_status: string }
        Returns: undefined
      }
      admin_delete_tour: { Args: { _tour_id: string }; Returns: undefined }
      admin_dismiss_report: { Args: { _report_id: string }; Returns: undefined }
      admin_i18n_reference_check: {
        Args: never
        Returns: {
          id: string
          kind: string
          name_en: string
          name_ru: string
          problem: string
        }[]
      }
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
      admin_overview_stats: {
        Args: never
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
      admin_publish_tour: { Args: { _tour_id: string }; Returns: undefined }
      admin_reject_tour: {
        Args: { _reason: string; _tour_id: string }
        Returns: undefined
      }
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
      admin_save_region: {
        Args: { _id: string; _name_en: string; _name_ru: string }
        Returns: string
      }
      admin_set_admin: {
        Args: { user_id: string; value: boolean }
        Returns: undefined
      }
      admin_set_review_hidden: {
        Args: { _comment?: string; _hidden: boolean; _review_id: string }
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
      assert_active_user: { Args: never; Returns: string }
      assert_admin: { Args: never; Returns: string }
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
      change_booking_status: {
        Args: { booking_id: string; new_status: string; reason?: string }
        Returns: undefined
      }
      check_reference_names: {
        Args: { _name_en: string; _name_ru: string }
        Returns: undefined
      }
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
      create_review: {
        Args: { booking_id: string; rating: number; text: string }
        Returns: string
      }
      current_organizer_id: { Args: never; Returns: string }
      delete_own_account: { Args: never; Returns: undefined }
      delete_tour_translation: {
        Args: { p_lang: string; p_tour_id: string }
        Returns: boolean
      }
      get_home_feed: { Args: { p_lang?: string }; Returns: Json }
      get_my_organizer_profile: {
        Args: never
        Returns: {
          average_rating: number
          city: string | null
          completed_tours_count: number
          created_at: string
          description: string | null
          display_name: string
          id: string
          is_demo: boolean
          logo_url: string | null
          original_language: string
          phone: string | null
          rating_1: number
          rating_2: number
          rating_3: number
          rating_4: number
          rating_5: number
          region_id: string | null
          slug: string
          subscription_plan: string
          telegram: string | null
          total_reviews: number
          type: string
          updated_at: string
          user_id: string
          whatsapp: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "organizer_profiles"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      get_organizer_page: {
        Args: { p_lang?: string; p_reviews_limit?: number; p_slug: string }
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
      get_tour_page: {
        Args: { p_lang?: string; p_slug: string }
        Returns: Json
      }
      i18n_apply_reference_dictionary: { Args: never; Returns: Json }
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
      i18n_seed_demo_translations: { Args: never; Returns: number }
      is_active_organizer: { Args: { _organizer_id: string }; Returns: boolean }
      is_active_user: { Args: { _user_id: string }; Returns: boolean }
      is_admin: { Args: never; Returns: boolean }
      is_organizer: { Args: never; Returns: boolean }
      is_own_tour: { Args: { _tour_id: string }; Returns: boolean }
      jsonb_text_list: {
        Args: {
          _field: string
          _max_items: number
          _max_len: number
          _value: Json
        }
        Returns: string[]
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
      my_booking_organizer_contacts: {
        Args: never
        Returns: {
          booking_id: string
          organizer_name: string
          phone: string
          telegram: string
          whatsapp: string
        }[]
      }
      my_organizer_id: { Args: never; Returns: string }
      organizer_dashboard_stats: {
        Args: never
        Returns: {
          average_rating: number
          bookings_30d: number
          new_bookings: number
          published_tours: number
          total_reviews: number
          total_tours: number
        }[]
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
      purge_demo_data: { Args: never; Returns: Json }
      recalc_ratings: {
        Args: { _organizer_id: string; _tour_id: string }
        Returns: undefined
      }
      reply_to_review: {
        Args: { reply: string; review_id: string }
        Returns: undefined
      }
      report_review: {
        Args: { _comment?: string; _reason: string; _review_id: string }
        Returns: undefined
      }
      save_tour: { Args: { _data: Json; _tour_id: string }; Returns: string }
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
      set_active_mode: { Args: { mode: string }; Returns: undefined }
      set_preferred_language: { Args: { p_lang: string }; Returns: undefined }
      set_tour_hidden: {
        Args: { _hidden: boolean; _tour_id: string }
        Returns: undefined
      }
      slugify: { Args: { _value: string }; Returns: string }
      soft_delete_tour: { Args: { _tour_id: string }; Returns: undefined }
      submit_tour_for_review: { Args: { _tour_id: string }; Returns: undefined }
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
      unique_reference_slug: {
        Args: { _table: string; _value: string }
        Returns: string
      }
      unique_tour_slug: {
        Args: { _exclude?: string; _title: string }
        Returns: string
      }
      update_review: {
        Args: { rating: number; review_id: string; text: string }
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
