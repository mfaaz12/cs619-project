# users/admin.py
from django.contrib import admin
from .models import User


@admin.register(User)
class UserAdmin(admin.ModelAdmin):
    list_display = ("username", "email", "role", "is_staff", "is_active")
    list_filter = ("role", "is_staff", "is_active")
    search_fields = ("username", "email")

# Note: Supplier/Product/BulkBid models are defined in other apps (`suppliers`, `products`, `bids`).
# To avoid duplicate admin sections, we only register the `User` model here.
