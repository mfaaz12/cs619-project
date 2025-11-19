from django.db.models import Count, Prefetch
from rest_framework import viewsets, status
from rest_framework.decorators import action
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import BulkRequest, Bid
from .serializers import BulkRequestSerializer, BidSerializer
from .permissions import IsRetailOrWhole, IsSupplier
from django.db import transaction
from decimal import Decimal
from orders.models import Order, OrderItem, Address
from orders.serializers import OrderSerializer

class BulkRequestViewSet(viewsets.ModelViewSet):
    """
    Retailer/Wholesaler create & see their own requests.
    Admin sees all.
      GET /api/bulk-requests/
      POST /api/bulk-requests/
      GET /api/bulk-requests/mine/
      GET /api/bulk-requests/{id}/
      PATCH /api/bulk-requests/{id}/close/
    """
    permission_classes = [IsAuthenticated, IsRetailOrWhole]
    serializer_class = BulkRequestSerializer

    def get_queryset(self):
        qs = BulkRequest.objects.select_related("user","material").annotate(bids_count=Count("bids")).order_by("-created_at")
        u = self.request.user
        if getattr(u, "role","") != "ADMIN":
            qs = qs.filter(user=u)
        return qs

    @action(detail=False, methods=["get"])
    def mine(self, request):
        qs = BulkRequest.objects.filter(user=request.user).select_related("material").annotate(bids_count=Count("bids")).order_by("-created_at")
        ser = self.get_serializer(qs, many=True)
        return Response(ser.data)

    @action(detail=True, methods=["patch"])
    def close(self, request, pk=None):
        br = self.get_object()
        if getattr(request.user,"role","") != "ADMIN" and br.user_id != request.user.id:
            return Response({"detail":"Not owner"}, status=403)
        br.status = "CLOSED"
        br.save(update_fields=["status"])
        return Response({"id": br.id, "status": br.status})

    @action(detail=True, methods=["patch"])
    def claim(self, request, pk=None):
        """
        A wholesaler may 'claim' (accept) a bulk request directly by providing `unit_price`.
        This will create/update an ACCEPTED Bid for the wholesaler, reject other bids, and close the bulk request.
        """
        br = self.get_object()
        role = getattr(request.user, "role", "")
        if role not in ("WHOLESALER", "ADMIN"):
            return Response({"detail": "Only wholesalers or admin may claim"}, status=403)
        if br.status == "CLOSED":
            return Response({"detail": "Bulk request already closed"}, status=400)

        unit_price = request.data.get("unit_price")
        if unit_price is None:
            return Response({"detail": "unit_price is required to claim"}, status=400)

        with transaction.atomic():
            # create or update this supplier's bid as ACCEPTED
            bid, created = Bid.objects.update_or_create(
                bulk_request=br,
                supplier=request.user,
                defaults={"unit_price": unit_price, "status": "ACCEPTED"},
            )
            # reject other bids
            Bid.objects.filter(bulk_request=br).exclude(id=bid.id).update(status="REJECTED")
            # close BR and attach accepted bid
            br.status = "CLOSED"
            br.accepted_bid = bid
            br.save(update_fields=["status", "accepted_bid"])

        return Response({"accepted_bid": bid.id, "bulk_request": br.id, "status": br.status})

    @action(detail=True, methods=["patch"])
    def reject(self, request, pk=None):
        """
        A wholesaler may explicitly reject a bulk request (records a REJECTED Bid for that supplier).
        This does not close the bulk request.
        """
        br = self.get_object()
        role = getattr(request.user, "role", "")
        if role not in ("WHOLESALER", "ADMIN"):
            return Response({"detail": "Only wholesalers or admin may reject"}, status=403)
        if br.status == "CLOSED":
            return Response({"detail": "Bulk request already closed"}, status=400)

        # create or update rejected bid
        bid, created = Bid.objects.update_or_create(
            bulk_request=br,
            supplier=request.user,
            defaults={"unit_price": request.data.get("unit_price") or 0, "status": "REJECTED"},
        )
        return Response({"rejected_bid": bid.id, "bulk_request": br.id, "status": br.status})

    @action(detail=True, methods=["post"])
    def purchase(self, request, pk=None):
        """
        One-step purchase: Retailer (owner of the bulk request) can purchase the accepted bid directly.

        Expected payload:
          { "address": { "line1": "...", "city": "...", "state": "", "zip": "", "phone": "..." }, "payment_method": "cod" }

        Creates Order + OrderItem, decrements stock, closes BulkRequest.
        """
        br = self.get_object()
        user = request.user
        # only owner or admin may purchase
        if getattr(user, "role", "") != "ADMIN" and br.user_id != user.id:
            return Response({"detail": "Not owner"}, status=403)

        if br.status == "CLOSED":
            return Response({"detail": "Bulk request already closed"}, status=400)

        if not br.accepted_bid:
            return Response({"detail": "No accepted offer to purchase"}, status=400)

        data = request.data or {}
        addr_data = data.get("address")
        payment_method = data.get("payment_method", "cod")

        if not addr_data or not addr_data.get("line1") or not addr_data.get("city") or not addr_data.get("phone"):
            return Response({"detail": "address.line1, city and phone are required"}, status=400)

        bid = br.accepted_bid
        price = Decimal(str(getattr(bid, "unit_price", 0)))
        qty = int(br.qty)

        with transaction.atomic():
            # save address snapshot (optional)
            Address.objects.create(user=user, **{k: addr_data.get(k, "") for k in ["line1", "city", "state", "zip", "phone"]})

            order = Order.objects.create(
                user=user,
                address=f"{addr_data.get('line1')}, {addr_data.get('city')}{', '+addr_data.get('state') if addr_data.get('state') else ''} {addr_data.get('zip','')} • {addr_data.get('phone')}",
                status="PLACED",
                subtotal=price * qty,
                tax=Decimal("0.00"),
                delivery_charges=Decimal("0.00"),
                total=(price * qty),
                payment_method=payment_method,
            )

            OrderItem.objects.create(
                order=order,
                material=br.material,
                title=br.material.title,
                sku=br.material.sku,
                unit=br.material.unit,
                qty=qty,
                price=price,
                line_total=price * qty,
            )

            # decrement material stock
            br.material.stock_qty = max(0, br.material.stock_qty - qty)
            br.material.save(update_fields=["stock_qty"])

            # close bulk request
            br.status = "CLOSED"
            br.save(update_fields=["status"])

        ser = OrderSerializer(order)
        return Response(ser.data, status=201)

class BidViewSet(viewsets.ModelViewSet):
    """
      Supplier places bids.
        GET  /api/bids/           -> my bids (supplier) / all (admin)
        POST /api/bids/           -> {bulk_request, unit_price, note}
        GET  /api/bids/mine/
        PATCH /api/bids/{id}/accept/   (request owner/admin)
    """
    permission_classes = [IsAuthenticated]
    serializer_class = BidSerializer

    def get_permissions(self):
        if self.action in ("create",):
            return [IsAuthenticated(), IsSupplier()]
        return [IsAuthenticated()]

    def get_queryset(self):
        qs = Bid.objects.select_related("bulk_request","supplier","bulk_request__material").order_by("-created_at")
        u = self.request.user
        role = getattr(u,"role","")
        if role == "SUPPLIER":
            qs = qs.filter(supplier=u)
        elif role == "ADMIN":
            pass
        else:
            # requester can see bids on their own bulk requests
            qs = qs.filter(bulk_request__user=u)
        return qs

    @action(detail=False, methods=["get"])
    def mine(self, request):
        # supplier's own bids
        qs = Bid.objects.filter(supplier=request.user).select_related("bulk_request","bulk_request__material").order_by("-created_at")
        ser = self.get_serializer(qs, many=True)
        return Response(ser.data)

    @action(detail=True, methods=["patch"])
    def accept(self, request, pk=None):
        """
        Only the bulk request owner (or admin) can accept a bid.
        Accepting: set this bid ACCEPTED, set others REJECTED, close bulk request.
        """
        bid = self.get_object()
        br = bid.bulk_request
        u = request.user
        if getattr(u,"role","") != "ADMIN" and br.user_id != u.id:
            return Response({"detail":"Not owner"}, status=403)
        if br.status == "CLOSED":
            return Response({"detail":"Bulk request already closed"}, status=400)

        # accept chosen bid
        bid.status = "ACCEPTED"
        bid.save(update_fields=["status"])
        # reject others
        Bid.objects.filter(bulk_request=br).exclude(id=bid.id).update(status="REJECTED")
        # close BR
        br.status = "CLOSED"
        br.accepted_bid = bid
        br.save(update_fields=["status","accepted_bid"])
        return Response({"accepted_bid": bid.id, "bulk_request": br.id, "status": br.status})
